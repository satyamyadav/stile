---
description: Track accessibility, or any other concern, with your own rule and score.
---

# Accessibility and other concerns

Write or wrap a rule, then give it a score of its own. For accessibility, ESLint's `jsx-a11y` rules work as one
Stile rule. Install `eslint@8 eslint-plugin-jsx-a11y @typescript-eslint/parser`, save as `rules/a11y.js`:

```js
const { Linter } = require("eslint");
const plugin = require("eslint-plugin-jsx-a11y");

const linter = new Linter();
linter.defineParser("ts", require("@typescript-eslint/parser"));
for (const [name, rule] of Object.entries(plugin.rules)) linter.defineRule(`jsx-a11y/${name}`, rule);

module.exports = {
  name: "a11y",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true,
  run({ file, report }) {
    if (!/\.[jt]sx$/.test(file.path)) return;
    const config = { parser: "ts", parserOptions: { ecmaFeatures: { jsx: true } }, rules: plugin.configs.recommended.rules };
    for (const m of linter.verify(file.content, config, { filename: file.path })) {
      // ESLint also reports comments that name other plugins' rules
      if (!m.ruleId?.startsWith("jsx-a11y/")) continue;
      report({ message: `${m.message} (${m.ruleId})`, line: m.line, column: m.column });
    }
  },
};
```

```js
rules: { "./rules/a11y.js": {} },
scoring: { custom: { accessibility: { rules: ["a11y"] } } },
```

This reads code only: it finds a missing `alt`, not low contrast.
