# Testing a local build

To use the released version, see [getting-started.md](getting-started.md).

## Install the built file

In the Stile repository:

```sh
npm install
npm run release:pack      # writes dist/release/stile-cli-<version>.tgz and stile-types-<version>.tgz
```

In a test project, install both, so that nothing comes from npm:

```sh
npm i -D /path/to/stile/dist/release/stile-types-<version>.tgz /path/to/stile/dist/release/stile-cli-<version>.tgz
```

## Rehearse a publish with Verdaccio

Verdaccio also serves what is on the public npm, so it refuses a version that is already released. Raise `version` in `packages/cli/package.json` and `packages/types/package.json` first.

```sh
npm run release:pack
docker run -d --name stile-verdaccio -p 127.0.0.1:4873:4873 verdaccio/verdaccio:6
npm adduser --registry http://localhost:4873 --auth-type=legacy     # a throwaway user
npm publish dist/release/stile-types-<version>.tgz --registry http://localhost:4873
npm publish dist/release/stile-cli-<version>.tgz --registry http://localhost:4873
```

In a test project:

```sh
echo "@stile:registry=http://localhost:4873" >> .npmrc
npm i -D @stile/cli
```

Keep `--registry` on every publish, so nothing goes to the public npm. Afterwards run
`docker rm -f stile-verdaccio`, remove the `.npmrc` line, and don't commit a lock file that points to `localhost`.

## Public projects to scan

| Project | Styling | `designSystem.packages` |
|---|---|---|
| [shadcn-ui/taxonomy](https://github.com/shadcn-ui/taxonomy) | Tailwind, shadcn | `components/ui` |
| [minimal-ui-kit/material-kit-react](https://github.com/minimal-ui-kit/material-kit-react) | MUI | `@mui/material`, `@mui/lab` |
| [ant-design/ant-design-pro](https://github.com/ant-design/ant-design-pro) | Ant Design | `antd`, `@ant-design/pro-components` |
| [excalidraw/excalidraw](https://github.com/excalidraw/excalidraw) | SCSS | `packages/excalidraw/components`, `radix-ui` |
| [calcom/cal.com](https://github.com/calcom/cal.com) | Tailwind monorepo | `./packages/ui`, `./packages/coss-ui` |

Clone with `git clone --depth 1`. Scanning reads files only; you don't need the project's dependencies.
