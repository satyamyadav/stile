// Every extension point in one place; each entry can be used on its own
module.exports = {
  project: "extend-demo",
  extends: ["./preset.js"],
  include: ["src/**/*"],
  tokens: "./tokens.json",
  loaders: [{ test: /\.i18n\.json$/, use: "./loaders/json.js" }],
  rules: {
    "./rules/no-inline-style.js": {},
    "./rules/empty-translation.js": {},
  },
  plugins: [["./plugins/team.js", { name: "web" }]],
  reporters: [
    "terminal",
    ["json", { file: "stile-report.json" }],
    // Sent only when WEBHOOK_URL is set
    ...(process.env.WEBHOOK_URL ? [["./reporters/webhook.js", { url: process.env.WEBHOOK_URL }]] : []),
  ],
  scoring: {
    custom: { markup: { rules: ["no-inline-style"] } },
  },
};
