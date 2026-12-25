import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { download, shaperAsset } from "./shaper";

const BODY = "#!/bin/sh\n";
const SHA = createHash("sha256").update(BODY).digest("hex");
const get = (status = 200) => (async () => new Response(BODY, { status })) as unknown as typeof fetch;

describe("shaper download", () => {
  let file: string;

  beforeEach(() => {
    file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stile-shaper-")), "bin", "shaper");
  });

  it("keeps a file with the right checksum, executable", async () => {
    await download("https://example.test/shaper", SHA, file, get());

    expect(fs.readFileSync(file, "utf-8")).toBe(BODY);
    expect(fs.statSync(file).mode & 0o111).not.toBe(0);
    expect(fs.readdirSync(path.dirname(file))).toEqual(["shaper"]);
  });

  it("leaves nothing behind when the checksum or the request fails", async () => {
    await expect(download("https://example.test/shaper", "0".repeat(64), file, get())).rejects.toThrow(/Checksum/);
    await expect(download("https://example.test/shaper", SHA, file, get(404))).rejects.toThrow(/HTTP 404/);

    expect(fs.readdirSync(path.dirname(file))).toEqual([]);
  });

  it("has a release for macOS and Linux only", () => {
    expect(shaperAsset("darwin", "arm64").name).toBe("shaper-darwin-arm64");
    expect(shaperAsset("linux", "x64").name).toBe("shaper-linux-amd64");
    expect(() => shaperAsset("win32", "x64")).toThrow(/WSL.*stile server/);
  });
});
