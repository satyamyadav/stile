---
description: Find icon-only controls with no accessible name, and track that or any other concern with its own score.
---

# Accessibility and other concerns

## Icon-only controls with no name

A screen reader has nothing to say for a button that holds only an icon, unless the code names it. The built-in
`a11y` rule finds such design system controls. It is one check of the code, not a sign that an app is accessible.

```js
rules: { a11y: { iconOnly: { IconButton: {}, Button: { size: "icon" } } } },
scoring: { custom: { accessibility: { rules: ["a11y"], checks: true } } },
```

`iconOnly` lists components by the name your design system exports, each with the props that make it icon-only:
`{}` for every use, `{ size: "icon" }`, `{ size: ["icon", "icon-sm"] }` for either, or `{ hasIconOnly: true }` for a
prop that is written bare or as `{true}`. All listed props must match, and only values written out count. Do not list a
component that also has text buttons as `Button: {}`: those count as passes and inflate the score. Give the prop that
makes it icon-only.

If your design system's components take the name in another prop, list it in `labelProps`, such as `label` (Atlaskit,
Carbon's `IconButton`), `accessibilityLabel` (Polaris), `iconDescription` (Carbon's `Button`) or `titleAccess` (MUI
icons):

```js
a11y: { iconOnly: { Button: { hasIconOnly: true } }, labelProps: ["iconDescription"] },
```

A control has a name when it has `aria-label`, `aria-labelledby`, `title` or one of your `labelProps`, when there is
text inside it, such as `sr-only` text, or when something inside it, or JSX in its `icon` prop, has one of those props
or `alt`. Text and props of an element hidden with `aria-hidden` or `hidden` do not count. Otherwise Stile reports it:

```
Icon-only <IconButton> has no accessible name. Add aria-label
```

With `labelProps` the message names them too, such as `Add aria-label or label`.

Findings are `info`: they show in the reports and dashboards but leave `compliance` as it is. With
`severity: "warn"` or `"error"` they count like other findings, but only in files that another rule also checks. A project that raises the severity of a preset's rule
has to repeat `iconOnly`, because a rule's options are replaced as a whole.

### The score

With `checks: true` the score is the share of checked controls that have a name. It is `null` when nothing was checked,
and it does not change `overall` unless you give it a [`weight`](scores.md#your-own-scores). A total across projects
weighs each project by the files it checked for compliance, so a project where no rule checks files is left out of it.

### Share it in a preset

The team that owns the design system knows which components are icon-only, so put the list in your
[preset](extending.md#share-settings-with-a-preset), and every project that extends it is checked.
[Update the apps to Stile 0.4.0 first](extending.md#share-settings-with-a-preset):

```js
module.exports = {
  rules: { a11y: { iconOnly: { IconButton: {} } } },
  scoring: { custom: { accessibility: { rules: ["a11y"], checks: true } } },
};
```

### What it can't tell

When the code does not make it clear, Stile says nothing and counts nothing:

- a spread (`{...props}`), `hidden` or `aria-hidden` (other than `false`) on the control;
- content it cannot read, such as `{children}` or `{t("close")}`, or an empty component that has a spread or sounds
  like text, such as `<Trans />`, `<Avatar />` or `<SrOnly />`;
- a component ending in `Tooltip` directly around the control with `title`, `label`, `aria-label` or `type="label"`, as
  some libraries name the control from it. Other tooltips do not name it;
- a `render` prop that draws a `span` or `div`, where the control is around it;
- a `render` or `asChild` wrapper that has a naming prop or a spread, or gives the control text through `render`;
- a component wrapped with `styled(...).attrs(...)`, which can set the name where the code does not show it.

It reads one file at a time, so it reports some controls that do have a name: one the component adds itself, one from a
`<label>` elsewhere or from the context around it, and one from an icon that names itself, as Ant Design's icons do with
the icon's name. Plain `<button>` tags and your own components are not checked.

## More checks, with ESLint

Write or wrap a rule, then give it a score of its own. ESLint's `jsx-a11y` rules work as one Stile rule. In two real
projects its rules for clicks, links and autofocus gave many false alarms, so start with the ones you trust. It sees
HTML tags, not your components, unless you map them. Install `eslint@8 eslint-plugin-jsx-a11y
@typescript-eslint/parser`, save as `rules/jsx-a11y.js`:

```js
const { Linter } = require("eslint");
const plugin = require("eslint-plugin-jsx-a11y");

const linter = new Linter();
linter.defineParser("ts", require("@typescript-eslint/parser"));
for (const [name, rule] of Object.entries(plugin.rules)) linter.defineRule(`jsx-a11y/${name}`, rule);

module.exports = {
  name: "jsx-a11y",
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
rules: { "./rules/jsx-a11y.js": {} },
scoring: { custom: { "jsx-a11y": { rules: ["jsx-a11y"] } } },
```

A project's own `scoring.custom` replaces the preset's. If your preset has the `accessibility` score and you want both,
list both:

```js
scoring: {
  custom: {
    accessibility: { rules: ["a11y"], checks: true },
    "jsx-a11y": { rules: ["jsx-a11y"] },
  },
},
```

Turning `a11y` off over a preset with that score also needs `scoring: { custom: {} }`, or a `custom` with only your other
scores: a score cannot name a rule that is off.

This reads code only: it finds a missing `alt`, not low contrast.
