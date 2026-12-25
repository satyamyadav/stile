// A plugin runs before and after a scan, and may add to the report
module.exports = ({ name }) => ({
  name: "team",
  apiVersion: 1,
  afterScan(run, report) {
    report.facts.push({ rule: "team", kind: "owner", name, file: "package.json", count: 1 });
  },
});
