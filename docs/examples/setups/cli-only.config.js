// Findings and scores in the terminal; nothing saved or sent
module.exports = {
  project: "web",
  extends: ["@stile/preset-react"],
  designSystem: { packages: ["@acme/ui"] },
  reporters: ["terminal"],
};
