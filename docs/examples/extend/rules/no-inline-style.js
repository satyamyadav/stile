// A rule on the TypeScript syntax tree
const ts = require("typescript");

module.exports = {
  name: "no-inline-style",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true, // its files count towards compliance
  run({ input, report }) {
    const source = input.data;
    const visit = (node) => {
      if (ts.isJsxAttribute(node) && node.name.getText(source) === "style") {
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        report({ message: "Inline style", line: line + 1, column: character + 1 });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  },
};
