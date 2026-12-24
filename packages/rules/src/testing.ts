/** Runs one rule on one piece of source, for the specs */
import * as ts from "typescript";
import { DesignSystem, FactInput, FindingInput, LoadResult, Rule } from "@stile/types";

export async function runRule(
  rule: Rule,
  content: string,
  { options = {}, path = "src/App.tsx", root = "/project", designSystem = {}, input }: {
    options?: unknown;
    path?: string;
    root?: string;
    designSystem?: Partial<DesignSystem>;
    input?: LoadResult;
  } = {}
) {
  const findings: FindingInput[] = [];
  const facts: FactInput[] = [];
  await rule.run(
    {
      file: { path, absolutePath: `${root}/${path}`, content },
      input: input ?? { kind: "ts-ast", data: ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true) },
      designSystem: { packages: [], ignore: [], tokens: [], ...designSystem },
      report: (finding) => findings.push(finding),
      fact: (fact) => facts.push(fact),
      share: () => undefined,
      use: () => undefined,
    },
    options
  );
  return { findings, facts };
}
