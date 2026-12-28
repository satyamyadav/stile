---
description: Fail a pull request on new design system problems, and only on the files it touches.
---

# Pull requests

Stop problems before they are merged, without failing people for files they didn't touch: `--changed` checks only the
files in the pull request. In those files it reports every finding, including older ones.

## GitHub Actions

```yaml
on: pull_request
jobs:
  stile:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 } # --changed needs the history
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npx --no-install stile scan --changed origin/${{ github.base_ref }} --fail-on error
```

## Read the result in a script

`--json` prints one JSON object instead of text, for a CI step, a bot or an editor:

```sh
npx --no-install stile scan --changed origin/main --json > stile-changes.json
```

```json
{
  "schemaVersion": 1,
  "partial": true,
  "base": "origin/main",
  "scanned": 3,
  "findings": [
    { "rule": "tokens", "severity": "warn", "file": "src/Card.tsx", "line": 12, "column": 20,
      "message": "Hardcoded color \"#2563eb\"; use token color.primary",  "data": { "category": "color", "value": "#2563eb" }, "added": true }
  ],
  "errors": []
}
```

- `added` is `true` when the finding is on a line that was added or edited since `base`, or in a new file. In a large
  app shared by several teams, that separates your problems from older ones. If git
  recognises that a file was moved within the project, its older lines stay older. A finding about a whole file, without
  a `line`, is `true` for a new file only.
- There are no scores, because the scan covers only the changed files (`scanned` says how many).
- `errors` lists files that could not be read or parsed; the command then exits 1.
- `--fail-on` still counts every finding in the changed files, added or not.
- Messages go to stderr. If the scan cannot run, stdout stays empty and the command exits 1.

To fail only on what a pull request adds:

```sh
npx --no-install stile scan --changed origin/main --json > stile-changes.json &&
  jq -e 'all(.findings[]; .added | not)' stile-changes.json
```

Without `--changed`, `stile scan --json` scans the whole project and prints it in the same way, without git. It has
`"partial": false`, adds `scores` and `counts`, and has no `base` or `added`. Nothing is saved or sent.

## Keep history too

`--changed` saves nothing. For a trend, also run a full scan on the main branch, and limit sending to it:

```js
reporters: ["terminal", ["http", { url: "https://stile.example.com", token: process.env.STILE_TOKEN, branches: ["main"] }]],
```

`branches` works on any reporter. The branch comes from git, or from `CI_COMMIT_BRANCH` (GitLab) or
`BRANCH_NAME` (Jenkins) when CI checks out a commit. A skipped reporter prints why.

A stricter config made for this: [setups](setups.md#block-problems-in-pull-requests).
