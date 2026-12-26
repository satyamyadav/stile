// What every project of a team shares; publish it as a package, such as @acme/stile-preset
module.exports = {
  designSystem: { packages: ["@acme/ui", "@acme/icons"] },
  rules: {
    dependency: { track: ["react", "@acme/ui"] },
    pattern: [{ id: "no-moment", import: "moment", message: "Use date-fns" }],
  },
  scoring: { weights: { adoption: 0.6, tokens: 0.2, compliance: 0.2 } },
};
