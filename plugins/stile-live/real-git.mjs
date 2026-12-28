// The git part of the mod against real git: node --no-warnings plugins/stile-live/real-git.mjs (Node 22.18 or later)
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { differing, head, since } from "./hooks/changed.ts";

const repo = fs.mkdtempSync(path.join(os.tmpdir(), "stile-live-"));
// The session starts in a subfolder, as in a monorepo
const cwd = path.join(repo, "app");
const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
const write = (name, text) => {
  fs.mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
  fs.writeFileSync(path.join(cwd, name), text);
};
const run = async ([command, ...args], stdin) => {
  const ran = spawnSync(command, args, { cwd, input: stdin, encoding: "utf8" });
  return { exitCode: ran.status, stdout: ran.stdout };
};

git("init", "-q");
for (const name of ["a b é.tsx", "dirty.tsx", "gone.tsx", "old name.tsx", "same.tsx", "back.css", "note.ts"]) {
  write(name, `${name}\n`.repeat(5));
}
write("../.gitignore", "ignored.tsx\n");
write("../outside.tsx", "1");
git("add", "-A");
git("commit", "-qm", "base");
write("dirty.tsx", "mine\n");
write("new before.tsx", "mine\n");

const base = await head(run);
const start = await differing(run, cwd, base);
assert.deepEqual(Object.keys(start).sort(), ["dirty.tsx", "new before.tsx"]);
const changed = async () => Object.keys(since(start, await differing(run, cwd, base))).sort();
assert.deepEqual(await changed(), []);

write("a b é.tsx", "changed\n");
write("note.ts", "not UI\n");
write("../outside.tsx", "not under cwd\n");
write("ignored.tsx", "ignored\n");
write("новый/ü 'q' \"d\".jsx", "untracked\n");
fs.unlinkSync(path.join(cwd, "gone.tsx"));
fs.renameSync(path.join(cwd, "old name.tsx"), path.join(cwd, "new name.tsx"));
fs.utimesSync(path.join(cwd, "same.tsx"), new Date(), new Date(Date.now() + 5000));
write("back.css", "for now\n");
const expected = ["a b é.tsx", "back.css", "new name.tsx", "новый/ü 'q' \"d\".jsx"].sort();
assert.deepEqual(await changed(), expected);

git("checkout", "--", "app/back.css");
git("add", "-A");
git("commit", "-qm", "during the session");
// A commit changes nothing: the same files, and what was dirty at the start stays out
assert.deepEqual(await changed(), expected.filter((name) => name !== "back.css"));

write("dirty.tsx", "mine, then theirs\n");
assert.ok((await changed()).includes("dirty.tsx"));

fs.rmSync(repo, { recursive: true });
await assert.rejects(head(async () => ({ exitCode: 128, stdout: "" })));
console.log("real git: ok");
