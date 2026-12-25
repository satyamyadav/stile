import { reporters } from "./index";

describe("reporters", () => {
  it("exports the built-ins with apiVersion 1", () => {
    const run = { project: "demo", root: "/tmp" };
    expect(Object.keys(reporters).sort()).toEqual(["http", "json", "servicenow", "terminal"]);
    for (const [name, factory] of Object.entries(reporters)) {
      const reporter = factory({ url: "http://127.0.0.1", table: "u_scan", username: "u", password: "p" }, run);
      expect(reporter).toMatchObject({ name, apiVersion: 1 });
      expect(!!reporter.remote).toBe(name === "http" || name === "servicenow");
    }
  });
});
