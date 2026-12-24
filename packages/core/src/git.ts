/** Identity of the scanned repository, read from its own folder. */
import { execFileSync } from "child_process";

function git(root: string, args: string[]): string | undefined {
  try {
    const out = execFileSync("git", ["-C", root, ...args], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
    return out.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Removes user names, passwords and tokens from a remote URL */
export function stripCredentials(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, "$1");
}

export function repositoryInfo(root: string) {
  const remote = git(root, ["config", "--get", "remote.origin.url"]);
  const branch = git(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  return {
    repository: remote && stripCredentials(remote),
    commit: git(root, ["rev-parse", "HEAD"]),
    branch: branch === "HEAD" ? undefined : branch,
  };
}
