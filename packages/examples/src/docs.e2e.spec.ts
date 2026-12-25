/** Runs the examples of docs/extending.md, so that they keep working */
import { spawn } from "child_process";
import * as fs from "fs";
import * as http from "http";
import { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { loadStore } from "../../ingest/src/start";

const repository = path.join(__dirname, "../../..");
const cli = path.join(repository, "packages/cli/bin/stile.js");

jest.setTimeout(60000);

it("runs every kind of extension in docs/examples/extend", async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "stile-extend-"));
  fs.cpSync(path.join(repository, "docs/examples/extend"), project, { recursive: true });
  // A real project has these installed
  fs.symlinkSync(path.join(repository, "node_modules"), path.join(project, "node_modules"));
  let posted = "";
  const hook = http.createServer((request, response) => {
    request.on("data", (chunk) => (posted += chunk));
    request.on("end", () => response.end());
  });
  await new Promise<void>((resolve) => hook.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${(hook.address() as AddressInfo).port}`;
    const status = await new Promise((resolve) =>
      spawn("node", [cli, "scan"], { cwd: project, env: { ...process.env, WEBHOOK_URL: url }, stdio: "ignore" }).on("close", resolve)
    );
    expect(status).toBe(0);
    const report = JSON.parse(fs.readFileSync(path.join(project, "stile-report.json"), "utf-8"));
    expect(report.findings.map((f: { rule: string }) => f.rule).sort()).toEqual([
      "empty-translation", "no-inline-style", "pattern", "tokens",
    ]);
    expect(report.facts).toContainEqual(expect.objectContaining({ kind: "owner", name: "web" }));
    expect(Object.keys(report.scores.custom)).toEqual(["markup"]);
    expect(JSON.parse(posted)).toMatchObject({ project: "extend-demo", errors: 1 });

    const store = await loadStore({ STILE_STORE: path.join(project, "my-store.js"), MY_STORE_FILE: path.join(project, "s.jsonl") });
    await store.save(report);
    await store.save(report);
    expect(await store.query({ type: "trend" })).toMatchObject({ points: [{ scan: { project: "extend-demo" } }] });
  } finally {
    hook.close();
    fs.rmSync(project, { recursive: true, force: true });
  }
});
