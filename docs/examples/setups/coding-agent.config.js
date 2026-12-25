// Short output for an agent to read, and a local history for "stile mcp"
module.exports = {
  project: "web",
  extends: ["@stile/preset-react"],
  designSystem: { packages: ["@acme/ui"] },
  tokens: "./tokens.json",
  reporters: [["terminal", { maxFindings: 20 }], ["store", { file: ".stile/stile.db" }]],
};
