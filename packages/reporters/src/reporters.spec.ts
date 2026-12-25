import { reporters } from "./index";

describe("reporters", () => {
  it("exports the built-ins with apiVersion 1", () => {
    const run = { project: "demo", root: "/tmp" };
    expect(Object.keys(reporters).sort()).toEqual(["http", "json", "kafka", "s3", "servicenow", "terminal"]);
    // "s3" and "kafka" need a client library: see external.spec.ts
    for (const [name, factory] of Object.entries(reporters).filter(([name]) => !["s3", "kafka"].includes(name))) {
      const reporter = factory({ url: "http://127.0.0.1", table: "u_scan", username: "u", password: "p" }, run);
      expect(reporter).toMatchObject({ name, apiVersion: 1 });
      expect(!!reporter.remote).toBe(name === "http" || name === "servicenow");
    }
  });
});
