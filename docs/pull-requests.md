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

## Keep history too

`--changed` saves nothing. For a trend, also run a full scan on the main branch, and limit sending to it:

```js
reporters: ["terminal", ["http", { url: "https://stile.example.com", token: process.env.STILE_TOKEN, branches: ["main"] }]],
```

`branches` works on any reporter. The branch comes from git, or from `CI_COMMIT_BRANCH` (GitLab) or
`BRANCH_NAME` (Jenkins) when CI checks out a commit. A skipped reporter prints why.

A stricter config made for this: [setups](setups.md#block-problems-in-pull-requests).
