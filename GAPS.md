# Stile gap list

Collected 2026-12-25 across four areas: `rootDir` and paths, false violations, score and counts, export. This describes the 1.2 code, which has since been fixed or replaced by 2.0.

**Evidence:** `R` = reproduced, `C` = read from code only. S3, Kafka and ClickHouse were stand-ins (stubs or fakes). Postgres and Grafana were not run.

**Paths:** `cli`, `core`, `plugins`, `exporter`, `loader` mean `packages/<name>/src/index.ts`. `sample` means `packages/plugins/src/sample-plugin.ts`.

## Fix first

| Sev | Where | Gap | Ev |
|---|---|---|---|
| High | exporter:108 | A failed export logs the whole error object, including the bearer token and full report body, to the console and CI logs | R |

## 1. `rootDir`, paths and config

| Sev | Where | Gap | Ev |
|---|---|---|---|
| High | cli:25,144 | Config `rootDir` is ignored because the `--path` default `./src` wins. From a subfolder with `-c ../base.js`: 0 files, 100%, exit 0 | R |
| High | cli:144, core:246 | `rootDir` and `--path` resolve against the current directory, never the config's folder | R (cwd), C (consequence) |
| High | core:245,359 | A nonexistent root, or `--path` pointing at a file, gives 0 files, 100% and success | R |
| High | cli:148, core:244-249 | No default excludes, so `node_modules` is scanned unless listed | R |
| High | core:247 | `exclude` is relative to `rootDir` (undocumented). `app/components/**`, `components`, `components/`, `**/components` exclude nothing. `dist/**` and `node_modules/**` match only at the top level | R |
| High | cli:259-260, core:332 | A rule `test` with the `g` flag keeps `lastIndex` and skips files | R |
| Medium | core:253,332 | `test` matches the absolute path, so `/^components\//` matches nothing and scores 100%. Unanchored patterns can match folders above the root | R, C |
| Medium | cli:113-118 | `validate` never calls `validateConfig`: `{}`, a missing `rootDir`, a string `use` and export type `ftp` all pass | R |
| Medium | cli:262-274 | `plugins: []` with `use: [...]` ignores `use`. With both set, `use` is dropped. A string `use` becomes `[]` silently | R, C |
| Medium | cli:27-28,71 | Config `output.file` and `output.format` are ignored | R |
| Medium | cli:203, exporter:203 | `-o` and the file export `endpoint` resolve against the current directory | R |
| Low | cli:104-106 | `init -p <missing dir>` crashes with an ENOENT stack trace | R |
| Low | cli:99,211 | `init -p sub` writes `rootDir: "./src"`, which does not resolve against `sub` | C |
| Low | cli:26,131 | Config is looked for only in the current directory | R |
| Low | core:245 | Dot folders (such as `.storybook`) are skipped silently | R |
| Low | cli:159,173 | The `rootDir` and `RegExp` checks can never fire | C |

## 2. False and missed violations

FP = false positive, FN = false negative. Line numbers are in `plugins` unless marked.

| Sev | Rule | Line | Gap | Ev |
|---|---|---|---|---|
| High | accessibility | 129 | FP: every `<img>` is an error, including with `alt` or `alt=""` | R |
| High | accessibility | 142 | FP: every `<button>` warns, including with text or `aria-label` | R |
| Medium | accessibility | 129,142 | FN: `<Image>`, `<input type="image">`, `<div onClick>` | R |
| Low | accessibility | 129,142 | FP: `<imgix>`, `<buttonGroup>`, commented-out tags | R |
| High | inconsistent-spacing | 98 | FP: any indented line is reported as mixed tabs and spaces | R |
| High | inconsistent-spacing | 95,110 | FP: every line of a CRLF file has trailing whitespace | R |
| Low | inconsistent-spacing | 110 | FP: trailing spaces inside template literals | R |
| High | unused-components | 77 | FP: `<Foo/>` (no space) counts as unused | R |
| High | unused-components | 77-78 | FP: components used in another file count as unused | R |
| Medium | unused-components | 77 | FP: `component={Foo}` counts as unused | R |
| Medium | unused-components | 68 | FP: `export const MAX_SIZE` is reported as component `MAX` | R |
| Medium | unused-components | 68 | FN: `export default function`, `export { Foo }`, `export class` | R |
| Low | unused-components | 77 | FN: `// <Foo >` or `Array<Foo >` counts as usage | R |
| High | ds-usage | 35 | FP: `@ds/` and `@stile/` imports are not recognised | R |
| High | ds-usage | 35 | FP: multi-line imports are not recognised | R |
| High | ds-usage | 38 | FP: files with no UI warn and lower the score | R |
| Medium | ds-usage | 49 | FP: `#add`, `#1234`, `&#169;`, `#dad`, `to_rgb(x)` count as colors | R |
| Medium | ds-usage | 49 | FN: `color="red"`, `oklch()`, `RGB()` | R |
| Medium | ds-usage | 35 | FN: a commented-out import or `@uikit-unrelated` suppresses the warning | R |
| Medium | ds-usage | 35 | The `designSystemPrefixes` option in `agents/TRD.md:411` is ignored | R |
| Medium | no-inline-style | 14 | FP: `const style = {}`, comments, `data-style={x}`, `{ style = {} }` | R |
| Medium | no-inline-style | 14 | FN: `style="color:red"`, spread style | R |
| High | component-analysis | 175 | Aliased import: `MuiButton` is custom and a local `Button` is design-system | R |
| High | component-analysis | 188 | `<M.Button>` and `<Card.Header>` from MUI are custom | R |
| Medium | component-analysis | 179 | `@ui/*` and the local alias `@/...` are third-party | R |
| Low | component-analysis | 186 | Lowercase member tags such as `<motion.div>` are skipped | C |
| High | magic-numbers | sample:36 | FN: `"500px"`, `300ms`, `1_000`, `0x1F4`, `1e3` | R |
| Medium | magic-numbers | sample:36 | FN: numbers under 3 digits | R |
| Medium | magic-numbers | sample:36 | FP: comments, `"#333"`, ports, `0.125`, named constants | R |
| Low | magic-numbers | sample:72-75 | FN: a nearby version string suppresses a real number | R |
| High | all JSX rules | 8 | FN: `.js` and `.ts` files are skipped even when the config rule matches them | R |

## 3. Score and summary counts

`agents/TRD.md` defines no score formula, severity weighting, zero-file rule or deduplication rule.

### Calculation

| Sev | Where | Gap | Ev |
|---|---|---|---|
| High | core:358-360, 177 | Score is (files − violations) / files, so several violations in one file can score 0% | R |
| High | core:359 | Zero files scores 100% with exit 0 | R |
| High | core:58-63, 281 | A plugin that fails to load is skipped and files count as clean | R |
| High | core:306-308 | A plugin that throws is only warned about and the file counts as clean | R |
| High | core:47, 322 | A plugin whose `name` differs from the config reference is silently not run | R |
| High | core:170, 283 | Files no plugin applies to still count in the denominator | R |
| Medium | core:171-173 | Unreadable files drop out with no record in the report | R |
| Medium | core:276-279 | Overlapping rules run a plugin twice, doubling violations and occurrences | R |
| Medium | core:360 | 1 violation in 300 files rounds to 100% | R |
| Medium | core:177 | Errors and warnings weigh the same | C |
| Low | core:177 | `info` findings are in `findings` but not in `violations` | R |
| Medium | core:195-199 | `componentsAnalyzed` counts (file, component, source) rows. Third-party has no field. Grafana weights by occurrences instead | C |

### Reporting and storage

| Sev | Where | Gap | Ev |
|---|---|---|---|
| High | core:182, 265 | `meta.project` is the raw scan path (usually `./src`), so projects collide and one project can split | R (value), C (collision) |
| Medium | core:346-349 | The commit is read from the current directory's repo, not the scanned one. Outside git it is `unknown` and prints `fatal:` per file | R |
| High | infra/postgres/init.sql:30, loader:322,445 | Reserved word `column` is unquoted, so schema creation and findings inserts should fail | C |
| High | infra/postgres/init.sql:25, loader:322 | init.sql names the column `rule`, the loader inserts `plugin` | C |
| High | infra/postgres/init.sql | No `ds_component_usage` table in the startup script | C |
| High | loader:147,221,299, infra/clickhouse/init.sql:17 | ClickHouse does not deduplicate, so reloading a report doubles counts | C |
| High | loader:161 | Postgres keys reports on (project, commit), so different scans overwrite each other | C |
| Medium | loader:310-324 | With NULL line or column, reloads duplicate. Equal keys in one batch make the upsert error. `commit` is not inserted | C |
| Medium | loader:61-67 | No transaction, so a partial load can remain | C |
| Medium | loader:227-246 | The Postgres component insert is not batched and breaks above about 6,500 rows | C |
| Medium | infra/clickhouse/init.sql:50-60 | `daily_adherence` adds averages together on merge. No dashboard queries it | C |
| Low | loader:133-144 | `metrics` is validated but not stored | C |

### Grafana (`infra/grafana/dashboards/`, all read from code)

| Sev | Where | Gap |
|---|---|---|
| High | adherence-overview.json:60,161 | Violations are summed over all scans, so rescanning inflates them |
| High | component-analysis.json:29,59,103; token-drift.json:25,60,95,130,161,191 | Occurrences are summed over all scans. component-analysis:29,59 also ignore the time range |
| High | violation-insights.json:25,55,85,116 | `info` findings are counted as violations |
| Medium | violation-insights.json:143 | Projects with no findings are missing from the list, and fixed findings stay under "Latest Violations" |
| Medium | adherence-overview.json:130 | The daily score is an unweighted average across scans |
| Low | adherence-overview.json:192-197 | Duration is in ms but shown as seconds |
| Low | adherence-overview.json:25 | "Latest Adherence Score" ignores the time range |
| Low | token-drift.json:4 | "Token Drift" shows component categories only. No token data is collected |

## 4. Export

| Sev | Where | Gap | Ev |
|---|---|---|---|
| High | cli:82-83, core:237-240 | A failed export prints "Report exported successfully" | R |
| High | core:237-240, cli:66-90 | A failed export exits 0, even with `--export` | R |
| High | exporter:122 | A 302 redirect becomes a bodyless GET and reports success | R |
| High | core:229, exporter:86-111 | `retries` is never read | R (S3), C |
| High | exporter:41-44 | S3 uses `auth.value` as both access key ID and secret | R |
| High | exporter:173-185 | A negative `batchSize` loops forever on Kafka | R |
| Medium | exporter:67-79, cli:178-192 | Auth is not validated: `Bearer undefined` or a mistyped type reports success; basic with no value throws a raw TypeError | R |
| Medium | exporter:75 | Basic auth silently requires `user:pass` | C |
| Medium | exporter:48-60 | Kafka username is hardcoded, no TLS option, `auth.type` ignored, broker lists not split | C |
| Medium | exporter:40 | S3 region is fixed at `us-east-1`, with no endpoint option | C |
| Medium | exporter:133 | The S3 key embeds the scan path (`stile-reports/./src/...`) | R |
| Medium | exporter:137 | `s3://bucket/prefix` is used as the bucket name | R (stub) |
| Medium | cli:179-191 | A bad export block fails the scan even when disabled or with `--no-export` | R |
| Medium | core:208, cli:82 | An export block without `enabled: true` is skipped silently | R |
| Medium | core:208-209, cli:71 | Export runs before the local report is saved, so a report can upload and the scan then fail | R |
| Medium | cli:71,198-203, exporter:210 | A file export to the `-o` path is overwritten by the CLI | R |
| Medium | cli:199-201, loader/src/cli.ts:19 | ndjson drops summary, components and metrics, and `push` and `load` cannot parse it | R (push), C |
| Medium | exporter:216-219 | `push` does no report validation | R |
| Medium | loader:584-591 | Database failures return 400, and the exporter drops the loader's error text | R |
| Medium | loader:570,584 | No `bodyLimit`, so reports over 1 MiB get 413 | R |
| Medium | loader | The API has no authentication, ignores the exporter's key and listens on 0.0.0.0 | C |
| Low | exporter:33 | `timeout: 0` becomes 30000. S3 and Kafka ignore `timeout` | R, C |
| Low | exporter:169 | `batchSize: 0` becomes 100; HTTP, S3 and file ignore it | R, C |
| Low | exporter:122 | An endpoint ending in `/reports` posts to `/reports/reports` | R (stub) |
| Low | exporter:30-36, cli:189 | An endpoint without `http://` passes validation, then fails | R |
| Low | cli:28 | `--format` accepts any value | C |
| Low | exporter:173-199 | A partial Kafka failure leaves some data published | C |
| Low | exporter:210 | A relative file endpoint resolves against the current directory | C |

Checked and working: `--no-export` suppresses export; `--export` with `enabled` omitted exports; `--export` with no export block exits 1; a positive HTTP `timeout` is honoured; a normal report passes the loader's schema.

## Test gaps

| Where | Gap |
|---|---|
| packages/cli/src/index.spec.ts:66-103 | Placeholder tests that never import the CLI |
| packages/cli/jest.config.js:19 | `src/index.ts` is excluded from coverage |
| packages/examples/src/e2e/cli.e2e.spec.ts:43,94 | Runs from the example folder, which hides the `rootDir` and relative path bugs |
| packages/examples/src/e2e/cli.e2e.spec.ts:79,109,135 | Returns early, and so passes, on ENOENT or "Cannot find module" |
| packages/core/src/index.spec.ts:130-132 | Checks that summary fields exist, not their values |
| packages/core/src/index.spec.ts | `glob` arguments are never checked; no test for `exclude`, `g` flag, `use` or overlapping rules |
| exporter, loader | No tests |
