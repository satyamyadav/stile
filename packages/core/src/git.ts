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
    // GitLab and Jenkins check out a commit, and name its branch in the environment
    branch: branch === "HEAD" ? process.env["CI_COMMIT_BRANCH"] || process.env["BRANCH_NAME"] || undefined : branch,
  };
}

/**
 * Files under "root" that differ from where the branch left "ref", including untracked ones,
 * as paths relative to "root". Deleted files are left out.
 */
export function changedFiles(root: string, ref = "HEAD"): string[] {
  const list = (args: string[]) => {
    try {
      const out = execFileSync("git", ["-C", root, ...args], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 64 * 1024 * 1024,
      });
      return out.split("\0").filter(Boolean);
    } catch (error) {
      const { stderr, message } = error as Error & { stderr?: string };
      throw new Error(`Cannot list changed files against "${ref}": ${stderr?.split("\n")[0] || message}`);
    }
  };
  // A ref that looks like an option must not reach git as one
  if (ref.startsWith("-")) throw new Error(`Not a git ref: ${ref}`);
  // Before the first commit there is nothing to compare with: every file is new
  if (ref === "HEAD" && git(root, ["rev-parse", "--is-inside-work-tree"]) && !git(root, ["rev-parse", "HEAD"])) {
    return list(["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  }
  return [
    ...list(["diff", "--name-only", "--relative", "--diff-filter=d", "-z", "--merge-base", ref, "--"]),
    ...list(["ls-files", "--others", "--exclude-standard", "-z"]),
  ];
}
