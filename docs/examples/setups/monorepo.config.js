// One score for a whole monorepo, with the design system as one of its packages
module.exports = {
  project: "acme",
  extends: ["@stile/preset-react"],
  include: ["apps/*/src/**/*"],
  designSystem: { packages: ["./packages/ui"] },
  tokens: "./tokens.json",
};
