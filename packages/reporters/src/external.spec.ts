import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Report } from "@stile/types";
import { kafka } from "./kafka";
import { s3 } from "./s3";

const report = { scan: { project: "web/app", timestamp: "2026-12-01T10:00:00.000Z", scanId: "s1" } } as Report;
let root: string;

/** A stand-in for a client library, which records what it is sent */
function library(name: string, source: string): void {
  fs.mkdirSync(path.join(root, "node_modules", name), { recursive: true });
  fs.writeFileSync(path.join(root, "node_modules", name, "index.js"), source);
}

beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-peer-"))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const run = () => ({ root, project: "web/app" });
const sent = () => JSON.parse(fs.readFileSync(path.join(root, "sent.json"), "utf-8"));
/** Code that writes "x" to <root>/sent.json from a module that many folders down */
const record = (up: string) =>
  `require("fs").writeFileSync(require("path").join(__dirname, "${up}sent.json"), JSON.stringify(x))`;

it("names the library to install", () => {
  expect(() => s3({ bucket: "b" }, run())).toThrow("npm i -D @aws-sdk/client-s3");
  expect(() => kafka({ brokers: ["a:1"], topic: "t" }, run())).toThrow("npm i -D kafkajs");
});

it("puts one object per scan in S3", async () => {
  library(
    "@aws-sdk/client-s3",
    `exports.S3Client = class { async send(command) { const x = command.input; ${record("../../../")} } destroy() {} };
     exports.PutObjectCommand = class { constructor(input) { this.input = input; } };`
  );
  await s3({ bucket: "b" }, run()).send(report);
  expect(sent()).toMatchObject({ Bucket: "b", Key: "stile/web_app/2026-12-01/s1.json" });
});

it("gives up on S3 after the timeout", async () => {
  library(
    "@aws-sdk/client-s3",
    `exports.S3Client = class { send(command, { abortSignal }) {
       return new Promise((resolve, reject) => abortSignal.addEventListener("abort", () => reject(new Error("aborted")))); } destroy() {} };
     exports.PutObjectCommand = class {};`
  );
  // The signal's own timer does not keep Node running
  const alive = setTimeout(() => undefined, 1000);
  await expect(s3({ bucket: "b", timeout: 20 }, run()).send(report)).rejects.toThrow("aborted");
  clearTimeout(alive);
});

it("sends one message per scan to Kafka, keyed by project", async () => {
  library(
    "kafkajs",
    `exports.CompressionTypes = { GZIP: 1 }; exports.logLevel = { NOTHING: 0 };
     exports.Kafka = class { producer() { return {
       async connect() {}, async disconnect() {},
       async send(x) { ${record("../../")} } }; } };`
  );
  await kafka({ brokers: ["a:1"], topic: "scans" }, run()).send(report);
  expect(sent()).toMatchObject({ topic: "scans", compression: 1, messages: [{ key: "web/app" }] });
});
