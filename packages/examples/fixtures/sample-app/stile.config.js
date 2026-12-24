module.exports = {
  project: "sample-app",
  designSystem: {
    packages: ["@acme/ui"],
    ignore: ["react-router-dom"],
  },
  tokens: "./tokens.json",
  rules: {
    "component-usage": {},
    tokens: {},
    dependency: { track: ["react"] },
    pattern: [{ id: "no-moment", import: "moment", severity: "error" }],
  },
  reporters: ["terminal", ["json", { file: "stile-report.json" }]],
};
