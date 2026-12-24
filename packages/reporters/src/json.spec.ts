import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { json } from "./json";
import { testReport } from "./testReport";

describe("json reporter", () => {
  let root: string;
  beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-json-"))));
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    [undefined, "stile-report.json"],
    [{ file: "out/deep/report.json" }, "out/deep/report.json"],
  ])("writes the full report under the root with %j", async (options, expected) => {
    const report = testReport();
    await json(options, { project: "demo", root }).send(report);
    expect(JSON.parse(fs.readFileSync(path.join(root, expected), "utf-8"))).toEqual(report);
  });

  it("fails when the file cannot be written", async () => {
    await expect(json({ file: "." }, { project: "demo", root }).send(testReport())).rejects.toThrow();
  });
});
