import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { projectScoring } from "./scoring";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "stile-mcp-scoring-"));
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

function config(name: string, content: string): string {
  const file = path.join(folder, name);
  fs.writeFileSync(file, content);
  return file;
}

it("reads scoring from the file STILE_CONFIG names, presets included", () => {
  const file = config(
    "scoring.config.js",
    `module.exports = { project: "web", extends: ["@stile/preset-react", { scoring: { weights: { tokens: 1 } } }],
      scoring: { formulas: { adoption: () => 0.5 } } };`
  );
  const scoring = projectScoring({ STILE_CONFIG: file });
  expect(scoring.weights).toEqual({ tokens: 1 });
  expect(Object.keys(scoring.formulas ?? {})).toEqual(["adoption"]);
});

it("uses the built-in scoring without a config, and reports a broken one", () => {
  expect(projectScoring({})).toEqual({});
  expect(() => projectScoring({ STILE_CONFIG: config("broken.config.js", "module.exports = {") })).toThrow(
    "Failed to load scoring"
  );
});
