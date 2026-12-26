// One project: every scan is kept, for "stile report" and "stile dashboard"
module.exports = {
  project: "web",
  extends: ["@stile/preset-react"],
  designSystem: { packages: ["@acme/ui"] },
  tokens: "./tokens.json",
  reporters: ["terminal", ["json", { file: "stile-report.json" }], ["store", { file: ".stile/stile.db" }]],
};
