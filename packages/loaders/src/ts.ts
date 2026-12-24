import * as ts from "typescript";
import { Loader, SourceFile } from "@stile/types";

function scriptKind(file: string): ts.ScriptKind {
  if (/\.tsx$/i.test(file)) return ts.ScriptKind.TSX;
  if (/\.jsx$/i.test(file)) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/i.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

export const tsLoader: Loader<ts.SourceFile> = {
  name: "ts",
  apiVersion: 1,
  load(file: SourceFile) {
    const data = ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true, scriptKind(file.path));
    // Not part of the public typings, but the only way to get syntax errors without building a program
    const [problem] = (data as ts.SourceFile & { parseDiagnostics?: ts.DiagnosticWithLocation[] }).parseDiagnostics ?? [];
    if (problem) {
      const { line, character } = data.getLineAndCharacterOfPosition(problem.start);
      const error = new Error(
        `${file.path}:${line + 1}:${character + 1} ${ts.flattenDiagnosticMessageText(problem.messageText, " ")}`
      );
      error.name = "ParseError";
      throw error;
    }
    return { kind: "ts-ast", data };
  },
};
