// A store for stile-ingest and stile-mcp (STILE_STORE): one report per line of a file
const fs = require("fs");
const { runQuery } = require("@stile/types");

module.exports = (env) => {
  const file = env.MY_STORE_FILE || "stile-scans.jsonl";
  const read = () =>
    fs.existsSync(file) ? fs.readFileSync(file, "utf-8").split("\n").filter(Boolean).map(JSON.parse) : [];
  return {
    name: "jsonl",
    apiVersion: 1,
    async save(report) {
      // The same scan can arrive twice
      if (!read().some((r) => r.scan.scanId === report.scan.scanId)) fs.appendFileSync(file, `${JSON.stringify(report)}\n`);
    },
    async query(query) {
      return runQuery(read(), query);
    },
  };
};
