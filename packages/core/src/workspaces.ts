/** The packages of a repository, read from their manifests. Nothing in them is run. */
import * as fs from "fs";
import * as path from "path";
import { globSync } from "glob";

export interface WorkspacePackage {
  folder: string;
  manifest: Record<string, any>;
}

function read(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, "");
  } catch {
    return undefined;
  }
}

export function readManifest(folder: string): Record<string, any> | undefined {
  try {
    const manifest = JSON.parse(read(path.join(folder, "package.json")) ?? "null");
    return manifest && typeof manifest === "object" ? manifest : undefined;
  } catch {
    return undefined;
  }
}

/** The "packages" list of pnpm-workspace.yaml, as a block or an inline list */
function pnpmEntries(root: string): string[] {
  const lines = (read(path.join(root, "pnpm-workspace.yaml")) ?? "").split(/\r?\n/).map((line) => line.replace(/(^|\s)#.*$/, ""));
  const start = lines.findIndex((line) => /^packages\s*:/.test(line));
  if (start === -1) return [];
  const unquote = (text: string) => text.trim().replace(/^(["'])(.*)\1$/, "$2");
  const inline = /\[(.*)\]/.exec(lines[start]);
  if (inline) return inline[1].split(",").map(unquote).filter(Boolean);

  const list: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (item) list.push(unquote(item[1]));
    else if (/^\S/.test(line)) break;
  }
  return list;
}

/** The workspace globs of a folder: "workspaces" of package.json and pnpm-workspace.yaml */
export function workspaceEntries(root: string): string[] {
  const workspaces = readManifest(root)?.["workspaces"];
  const list = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
  return [...(Array.isArray(list) ? list : []), ...pnpmEntries(root)].filter((entry) => typeof entry === "string");
}

/** The folder itself, or the one above it in the same repository, that declares workspaces */
export function workspaceRoot(folder: string): string {
  for (let dir = folder; ; dir = path.dirname(dir)) {
    if (workspaceEntries(dir).length) return dir;
    if (fs.existsSync(path.join(dir, ".git")) || path.dirname(dir) === dir) return folder;
  }
}

/** The package in the folder and every workspace it lists, inside the folder only */
export function workspacePackages(root: string): WorkspacePackage[] {
  const include: string[] = [];
  const ignore = ["**/node_modules/**"];
  for (const entry of workspaceEntries(root)) {
    const negated = entry.startsWith("!");
    const folder = entry.slice(negated ? 1 : 0).replace(/^\.\//, "").replace(/\/+$/, "");
    if (!folder || folder.startsWith("/") || folder.split("/").includes("..")) continue;
    (negated ? ignore : include).push(`${folder}/package.json`);
  }
  const members = include.length ? globSync(include, { cwd: root, ignore, absolute: true }) : [];
  const folders = new Set([root, ...members.map((file) => path.dirname(file)).sort()]);
  return [...folders].flatMap((folder) => {
    const manifest = readManifest(folder);
    return manifest ? [{ folder, manifest }] : [];
  });
}
