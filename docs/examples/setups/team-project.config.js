// A project of a team with a shared server; only the main branch is sent
module.exports = {
  project: "web",
  extends: ["@stile/preset-react", "./shared-preset.js"],
  tokens: "./tokens.json",
  reporters: [
    "terminal",
    ["http", { url: "https://stile.example.com", token: process.env.STILE_TOKEN, branches: ["main"], optional: true }],
  ],
};
