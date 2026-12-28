---
description: The five built-in rules and their options.
---

# Rules

A rule checks the code. It reports findings, and counts what the scores are made of. Turn rules on by name, each with
its options, and off with `false`:

```js
rules: {
  "component-usage": {},
  tokens: { severity: "error" },
  dependency: { track: ["react", "@acme/ui"] },
  pattern: [{ id: "no-moment", import: "moment", message: "Use date-fns" }],
  structure: { rules: [{ id: "hooks", files: "**/use*.ts", mustBeIn: "src/hooks" }] },
},
```

| Rule | Options | What it does |
| --- | --- | --- |
| `component-usage` | `{}` | Records every JSX element as a `component` fact, categorised `ds`, `custom`, `other` or `ignored`. Feeds `adoption`. Marks your own components that are [built on the design system](scores.md#built-on-the-design-system). |
| `tokens` | `{}` | In style contexts, records token use and reports each hardcoded value, naming a matching token if one exists. Feeds `tokens`. |
| `dependency` | `{ track: [...] }` | Records the installed (or declared) version of each tracked package, and of each design system package. Reports nothing. |
| `pattern` | `[{ id, import \| prop \| text \| element, severity?, message? }]` | `import` bans a package and its subpaths. `prop` bans `"Component.prop"`, or `"prop"` on any element. `text` bans text as written. `element` bans a plain HTML tag, such as `"button"`, except in the files of a design system [named by path](config.md#design-system-in-the-repository); tags made without JSX (`styled.button`, `React.createElement("button")`) are not seen, and attributes are not looked at (`<input type="checkbox">` counts as `input`). |
| `structure` | `{ rules: [{ id, files, mustBeIn?, name?, severity?, message? }] }` | `files` is a glob. `mustBeIn` is a folder the matching files must sit in, at any depth. `name` is a regular expression for the file name without its extension. |

Each list entry needs an `id`; `severity` is `info`, `warn` or `error`; unknown settings are errors. Rules with `checks: true` count their files towards `compliance`.

The `tokens` rule reads TypeScript and JSX, stylesheets (CSS, SCSS, Sass, Less) and Tailwind class names. If you set `include` yourself, list your stylesheets too. Token names code uses that differ from the token file can be listed in `"$aliases"`. See [tokens](tokens.md).

Anything else you want to check: [write a rule](extending.md#write-a-rule).
