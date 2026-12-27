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
  fs.mkdirSync(path.join(project, "node_modules/typescript"), { recursive: true });
  fs.symlinkSync(path.join(repository, "node_modules/@stile"), path.join(project, "node_modules/@stile"));
  // The project's TypeScript may be any version, so a rule must not use it on Stile's tree
  fs.writeFileSync(path.join(project, "node_modules/typescript/index.js"), 'throw new Error("not the TypeScript of Stile");');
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

const setups = path.join(repository, "docs/examples/setups");

it.each(fs.readdirSync(setups).filter((f) => f.endsWith(".config.js")))("scans with the %s setup", async (setup) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "stile-setup-"));
  try {
    fs.cpSync(setups, project, { recursive: true });
    fs.copyFileSync(path.join(project, setup), path.join(project, "stile.config.js"));
    const source = 'import { Button } from "@acme/ui";\nexport const App = () => <Button>Save</Button>;\n';
    for (const file of ["src/App.tsx", "src/components/ui/button.tsx", "apps/web/src/App.tsx", "packages/ui/index.tsx"]) {
      fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
      fs.writeFileSync(path.join(project, file), source);
    }
    fs.writeFileSync(path.join(project, "package.json"), "{}");
    fs.writeFileSync(path.join(project, "tokens.json"), '{ "color": { "primary": { "$value": "#0055ff" } } }');
    let output = "";
    const status = await new Promise((resolve) => {
      const child = spawn("node", [cli, "scan"], { cwd: project });
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("close", resolve);
    });
    expect({ status, output }).toMatchObject({ status: 0 });
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});
