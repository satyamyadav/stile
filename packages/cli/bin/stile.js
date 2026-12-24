#!/usr/bin/env node

// Runs from TypeScript sources during development; releases are bundled
const path = require("path");

process.env.TS_NODE_PROJECT = path.join(__dirname, "../tsconfig.lib.json");
require("tsconfig-paths").register({
  baseUrl: path.join(__dirname, "../.."),
  paths: { "@stile/*": ["*/src/index.ts"] },
});
require("@swc-node/register");
require("../src/index.ts");
