// Following a move from one library to another, and a React upgrade
module.exports = {
  project: "web",
  extends: ["@stile/preset-react"],
  designSystem: { packages: ["@acme/ui"] },
  rules: {
    dependency: { track: ["react", "@acme/ui", "@acme/legacy"] },
    pattern: [{ id: "legacy", import: "@acme/legacy", message: "Move to @acme/ui", severity: "warn" }],
  },
  scoring: { custom: { migration: { rules: ["pattern"] } } },
  reporters: ["terminal", ["store", { file: ".stile/stile.db" }]],
};
