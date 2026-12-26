/**
 * Builds the publishable package into dist/release/cli and packs it.
 * It does not publish: run `npm publish` in that folder to do so.
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const esbuild = require("esbuild");

const root = path.join(__dirname, "..");
const out = path.join(root, "dist/release/cli");
const bins = {
  stile: "packages/cli/src/index.ts",
  "stile-ingest": "packages/ingest/src/main.ts",
  "stile-mcp": "packages/mcp/src/main.ts",
};
// npm needs the repository to resolve the README's relative links
const links = {
  homepage: "https://satyamyadav.github.io/stile/",
  repository: { type: "git", url: "git+https://github.com/satyamyadav/stile.git" },
  bugs: "https://github.com/satyamyadav/stile/issues",
};
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf-8"));

const packages = fs
  .readdirSync(path.join(root, "packages"))
  .filter((name) => fs.existsSync(path.join(root, "packages", name, "package.json")));

// Third-party dependencies stay external, at the versions the packages declare
const dependencies = {};
for (const name of packages) {
  for (const [dependency, version] of Object.entries(read(`packages/${name}/package.json`).dependencies ?? {})) {
    if (!dependency.startsWith("@stile/")) dependencies[dependency] = version;
  }
}
delete dependencies["tsconfig-paths"];

fs.rmSync(out, { recursive: true, force: true });
for (const [name, entry] of Object.entries(bins)) {
  esbuild.buildSync({
    entryPoints: [path.join(root, entry)],
    outfile: path.join(out, "bin", `${name}.js`),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    packages: "bundle",
    external: Object.keys(dependencies).flatMap((d) => [d, `${d}/*`]),
    alias: Object.fromEntries(
      packages.map((p) => [`@stile/${p}`, path.join(root, `packages/${p}/src/index.ts`)])
    ),
    banner: { js: "#!/usr/bin/env node" },
    logLevel: "error",
  });
  fs.chmodSync(path.join(out, "bin", `${name}.js`), 0o755);
}

fs.writeFileSync(
  path.join(out, "package.json"),
  JSON.stringify(
    {
      name: "@stile/cli",
      version: read("packages/cli/package.json").version,
      description: "Measure design system adoption and adherence",
      license: "MIT",
      ...links,
      engines: { node: ">=22.13" },
      bin: Object.fromEntries(Object.keys(bins).map((name) => [name, `bin/${name}.js`])),
      files: ["bin", "infra"],
      dependencies,
    },
    null,
    2
  ) + "\n"
);
// What "stile server" and "stile dashboard" run. Named one by one, so that infra/.env is never packed
for (const asset of ["docker-compose.yml", "clickhouse", "grafana", "dashboard"]) {
  fs.cpSync(path.join(root, "infra", asset), path.join(out, "infra", asset), { recursive: true });
}
// The ingester container has no node_modules, so this build holds its dependencies too
esbuild.buildSync({
  entryPoints: [path.join(root, "packages/ingest/src/main.ts")],
  outfile: path.join(out, "infra/ingest/stile-ingest.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  alias: Object.fromEntries(packages.map((p) => [`@stile/${p}`, path.join(root, `packages/${p}/src/index.ts`)])),
  logLevel: "error",
});

for (const file of ["README.md", "LICENSE"]) fs.copyFileSync(path.join(root, file), path.join(out, file));
execFileSync("npm", ["pack", "--pack-destination", ".."], { cwd: out, stdio: "inherit" });

// The contracts, for people writing extensions
const types = path.join(root, "dist/release/types");
fs.rmSync(types, { recursive: true, force: true });
execFileSync(
  path.join(root, "node_modules/.bin/tsc"),
  [
    ..."--declaration --target es2022 --lib es2022 --module commonjs --strict --skipLibCheck".split(" "),
    "--types", "node", "--rootDir", "packages/types/src", "--outDir", types,
    "packages/types/src/index.ts",
  ],
  { cwd: root, stdio: "inherit" }
);
fs.writeFileSync(
  path.join(types, "package.json"),
  JSON.stringify(
    {
      name: "@stile/types",
      version: read("packages/types/package.json").version,
      description: "Contracts for Stile extensions",
      license: "MIT",
      ...links,
      main: "index.js",
      types: "index.d.ts",
    },
    null,
    2
  ) + "\n"
);
fs.copyFileSync(path.join(root, "LICENSE"), path.join(types, "LICENSE"));
execFileSync("npm", ["pack", "--pack-destination", ".."], { cwd: types, stdio: "inherit" });
