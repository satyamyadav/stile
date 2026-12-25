// Strict rules, for "stile scan --changed origin/main --fail-on error" in CI
module.exports = {
  project: "web",
  extends: ["@stile/preset-react"],
  designSystem: { packages: ["@acme/ui"] },
  tokens: "./tokens.json",
  rules: {
    tokens: { severity: "error" },
    pattern: [{ id: "no-raw-button", text: "<button", message: "Use Button from @acme/ui", severity: "error" }],
  },
  reporters: ["terminal"],
};
