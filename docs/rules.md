---
description: The seven built-in rules and their options.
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
  deprecated: { OldButton: "Use Button", "Menu.Legacy": "Use Menu.Item" },
  a11y: { iconOnly: { IconButton: {}, Button: { size: "icon" } } },
},
```

| Rule | Options | What it does |
| --- | --- | --- |
| `component-usage` | `{}` | Records every JSX element as a `component` fact, categorised `ds`, `custom`, `other` or `ignored`. Feeds `adoption`. Marks your own components that are [built on the design system](scores.md#built-on-the-design-system). |
| `tokens` | `{}` | In style contexts, records token use and reports each hardcoded value, naming a matching token if one exists. Feeds `tokens`. |
| `dependency` | `{ track: [...] }` | Records the installed (or declared) version of each tracked package, and of each design system package. Reports nothing. |
| `pattern` | `[{ id, import \| prop \| text \| element, severity?, message? }]` | `import` bans a package and its subpaths. `prop` bans `"Component.prop"`, or `"prop"` on any element. `text` bans text as written. `element` bans a plain HTML tag, such as `"button"`, except in the files of a design system [named by path](config.md#design-system-in-the-repository); tags made without JSX (`styled.button`, `React.createElement("button")`) are not seen, and attributes are not looked at (`<input type="checkbox">` counts as `input`). |
| `structure` | `{ rules: [{ id, files, mustBeIn?, name?, severity?, message? }] }` | `files` is a glob. `mustBeIn` is a folder the matching files must sit in, at any depth. `name` is a regular expression for the file name without its extension. |
| `deprecated` | `{ "Name": "what to use instead" }` | Reports each use of a listed design system component, with your text. A key can also be `"Name[prop]"` or `"Name[prop=value]"`, for the exact component only; a value the code doesn't show is reported as `info`. A name is the one the design system exports, also when the code renames it, re-exports it from its own files or wraps it in `styled`, `memo` or `observer`. It covers its members (`OldMenu` includes `<OldMenu.Item>`; the most specific entry wins). A file that only imports it is reported once, at the import. See [retire old components](how-to.md#retire-old-components). |
| `a11y` | `{ iconOnly: { "Name": props }, labelProps?: [...] }` | Reports icon-only design system controls with no accessible name, as `info`. See [accessibility](accessibility.md). |

Each list entry needs an `id`; `severity` is `info`, `warn` or `error`; unknown settings are errors. Rules with `checks: true` count their files towards `compliance`.

### What `deprecated` does not see

- `lazy(() => import("@acme/ui/OldButton"))`, `next/dynamic` and `require("@acme/ui").OldButton`.
- A name reached through a default object (`import UI from "@acme/ui"`, then `<UI.OldButton>`) or the namespace of a
  subpath (`import * as M from "@acme/ui/menu"`, then `<M.Item>`).
- Without a tag: a member or namespace, such as `as={Menu.Legacy}` or `as={UI.OldButton}`.
- Files that only re-export a component.
- A deep import of a file whose name the design system's barrel changes.
- For a prop or value: the default used when the prop isn't set, the design system's own files, helper calls such as
  `buttonVariants()`, `cloneElement`, and a component from `require()`, or a
  `styled` or `memo` wrapper, passed as a value. Object spreads from variables
  are reported as can't be read. Of `n && 5`, only the `5` is read.

A default import goes by its file or folder name (`ui/old-button.tsx` is `OldButton`, `qr-code.tsx` is `QrCode`); of
the package itself, by the name you give it. If two of your design systems have a component of the same name, both are
flagged: to retire only one, use `pattern` with `import` instead.

The `tokens` rule reads TypeScript and JSX, stylesheets (CSS, SCSS, Sass, Less) and Tailwind class names. If you set `include` yourself, list your stylesheets too. Token names code uses that differ from the token file can be listed in `"$aliases"`. See [tokens](tokens.md).

Anything else you want to check: [write a rule](extending.md#write-a-rule).
