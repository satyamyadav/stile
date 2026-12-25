// A preset: settings your projects share. Publish it as a package, or keep it in the repository
module.exports = {
  designSystem: { packages: ["@acme/ui"] },
  rules: {
    "component-usage": {},
    tokens: {},
    pattern: [{ id: "no-moment", import: "moment", message: "Use date-fns", severity: "error" }],
  },
};
