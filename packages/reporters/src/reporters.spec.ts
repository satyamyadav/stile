import { reporters } from "./index";

describe("reporters", () => {
  it("exports the built-ins with apiVersion 1", () => {
    const run = { project: "demo", root: "/tmp" };
    expect(Object.keys(reporters).sort()).toEqual(["http", "json", "terminal"]);
    for (const [name, factory] of Object.entries(reporters)) {
      const reporter = factory({ url: "http://127.0.0.1" }, run);
      expect(reporter).toMatchObject({ name, apiVersion: 1 });
      expect(!!reporter.remote).toBe(name === "http");
    }
  });
});
