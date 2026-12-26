---
description: Write a token file, connect it, and see how code is matched to your design tokens.
---

# Tokens

The token score is the share of style values that come from your design tokens:

```
token values / (token values + hardcoded values)
```

It shows `n/a` until the config names a token file.

## Let `init` create it

`stile init` builds `tokens.json` from what the project already declares:

- CSS variables in `:root`, Tailwind 4 `@theme` blocks and `tailwind.config.*`
- MUI themes: what is passed to `createTheme` or `extendTheme` (`palette`, or the light color scheme; the `fontSize` of each typography variant; `shape.borderRadius`; `spacing`)
- Ant Design themes: the `token` of `<ConfigProvider theme={...}>` and of `ThemeConfig` objects
- Chakra themes: `colors`, `space`, `fontSizes` and `radii` passed to `extendTheme`, `defineConfig` or `createSystem`

It reads these files and never runs your code. In themes it follows constants, spreads, property access and imports between your own files, including `tsconfig` path aliases. It sees through `createPaletteChannel`, `defineConfig`, `defineTokens` and `Object.freeze`, and reads `pxToRem(14)` as `14px`.

It leaves out what cannot be read without running it, such as other function calls, conditions, parameters, values imported from packages, and Ant Design component tokens. Dark color schemes are not listed, and where two themes use the same name the first one wins. So check the result. An existing `tokens.json` is used as it is, and `--no-tokens` skips this step.

If you already have a `stile.config.js`, or your tokens live elsewhere, write the file yourself.

## 1. Write the token file

Put `tokens.json` next to `stile.config.js`. It has up to four groups, `color`, `spacing`, `fontSize` and `radius`, nested as you like. Each token has a `$value` (the [W3C design token](https://www.designtokens.org/) form). Any other top-level group is an error.

For a Tailwind project with shadcn-style CSS variables:

```json
{
  "color": {
    "background": { "$value": "hsl(var(--background))" },
    "foreground": { "$value": "hsl(var(--foreground))" },
    "primary": {
      "DEFAULT": { "$value": "hsl(var(--primary))" },
      "foreground": { "$value": "hsl(var(--primary-foreground))" }
    }
  },
  "radius": {
    "lg": { "$value": "var(--radius)" },
    "md": { "$value": "calc(var(--radius) - 2px)" }
  }
}
```

For plain values:

```json
{
  "color": { "brand": { "$value": "#0055ff" } },
  "spacing": { "sm": { "$value": "8px" }, "md": { "$value": "16px" } },
  "fontSize": { "body": { "$value": "14px" } }
}
```

## 2. Name it in the config

```js
module.exports = {
  // ...
  tokens: "./tokens.json",
};
```

This top-level `tokens` is the file. `rules: { tokens: {} }` is the rule that reads it; keep both.

## 3. Scan

```sh
npx --no-install stile scan
```

A hardcoded value that equals a token is reported with `use token <name>`. One that no token has is reported with `no token has this value`: replace it, or add the token if it belongs in the design system.

## How code is matched to tokens

The group name is not part of the short names code uses:

| Token | Counts as used by |
|---|---|
| `color.primary.DEFAULT` | `bg-primary`, `text-primary`, `var(--primary)` |
| `color.primary.foreground` | `text-primary-foreground` |
| `radius.lg` | `rounded-lg` |

Theme paths work the same way:

| Token | Counts as used by |
|---|---|
| `color.primary.main` | `theme.palette.primary.main`, `color="primary.main"`, `var(--mui-palette-primary-main)` (or your `cssVarPrefix`) |
| `radius.borderRadius` | `theme.shape.borderRadius` |
| `fontSize.body2` | `theme.typography.body2`, `sx={{ typography: "body2" }}` |
| `color.primary` | `token.colorPrimary` (Ant Design) |
| `spacing.padding-sm` | `token.paddingSM` |

If your code uses another name, list it in `$aliases`: a class name, a CSS, Sass or Less variable, or a property path.

```json
{ "color": { "brand": { "$value": "#0055ff", "$aliases": ["--acme-blue", "$brand-color"] } } }
```

Stylesheets are only read if `include` lists them, for example `src/**/*.{ts,tsx,css,scss}`.
