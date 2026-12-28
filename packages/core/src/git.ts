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

/** Runs git for a comparison with "ref"; unlike git(), a failure is an error */
function compare(root: string, ref: string, args: string[]): string {
  // A ref that looks like an option must not reach git as one
  if (ref.startsWith("-")) throw new Error(`Not a git ref: ${ref}`);
  try {
    return execFileSync("git", ["-C", root, ...args], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024,
      // Would override -U0
      env: { ...process.env, GIT_DIFF_OPTS: "" },
    });
  } catch (error) {
    const { stderr, message } = error as Error & { stderr?: string };
    throw new Error(`Cannot list changed files against "${ref}": ${stderr?.split("\n")[0] || message}`);
  }
}

const names = (out: string) => out.split("\0").filter(Boolean);

/** Before the first commit there is nothing to compare with: every file is new */
const unborn = (root: string, ref: string) =>
  ref === "HEAD" && !!git(root, ["rev-parse", "--is-inside-work-tree"]) && !git(root, ["rev-parse", "HEAD"]);

/**
 * Files under "root" that differ from where the branch left "ref", including untracked ones,
 * as paths relative to "root". Deleted files are left out.
 */
export function changedFiles(root: string, ref = "HEAD"): string[] {
  const list = (args: string[]) => names(compare(root, ref, args));
  if (unborn(root, ref)) return list(["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  return [
    ...list(["diff", "--name-only", "--relative", "--diff-filter=d", "-z", "--merge-base", ref, "--"]),
    ...list(["ls-files", "--others", "--exclude-standard", "-z"]),
  ];
}

/**
 * Says whether a line of a changed file was added or edited since "ref". True for every line of a new file;
 * without a line, true for a new file only.
 */
export function addedLines(root: string, ref = "HEAD"): (file: string, line?: number) => boolean {
  if (unborn(root, ref)) return () => true;
  // Files that are not listed here, such as new ones, count as added in full
  const diff = (...args: string[]) =>
    compare(root, ref, ["diff", ...args, "-z", "--relative", "--diff-filter=adtu", "-M", "--merge-base", ref, "--"]);
  const ranges = new Map(names(diff("--name-only")).map((file) => [file, [] as Array<[number, number]>]));
  // Options that git settings or attributes could change are set here. "-z" leaves file names as they are
  const patch = diff(
    "-U0", "--inter-hunk-context=0", "--text", "--no-ext-diff", "--no-textconv", "--no-color",
    "--submodule=short", "--src-prefix=a/", "--dst-prefix=b/"
  );
  let header = false;
  let file = "";
  // Lines of the files themselves start with "+", "-" or "\\", so past a header only "@@" and "diff" are git's
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) header = true;
    else if (header && line.startsWith("+++ b/")) file = line.slice(6).replace(/\t$/, "");
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!hunk) continue;
    header = false;
    ranges.get(file)?.push([Number(hunk[1]), Number(hunk[1]) + Number(hunk[2] ?? 1) - 1]);
  }
  return (file, line) => {
    const added = ranges.get(file);
    return !added || (line !== undefined && added.some(([from, to]) => line >= from && line <= to));
  };
}
