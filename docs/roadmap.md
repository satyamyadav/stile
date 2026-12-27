---
description: What is planned for Stile, and what you can already build yourself.
---

# Roadmap

Planned, **not built yet**. Each extension will be named for its type, `@stile/<type>-<name>` (community
packages `stile-<type>-<name>`), and the `plugins` hook will be renamed `hook`, with `plugins` still accepted.

| Type | Planned packages | Later |
| --- | --- | --- |
| Loader | `loader-mdx` | `loader-vue`, `loader-svelte` |
| Rule | `rule-deprecated`, `rule-a11y` | `rule-prop-usage` |
| Reporter | `reporter-sarif`, `reporter-markdown`, `reporter-webhook` | |
| Hook | `hook-owners` (owning team from `CODEOWNERS`) | |
| Preset | | `preset-next` |
| Store | | `store-postgres` |

## Deprecated components and props

`rule-deprecated` will take a list of components and props to retire, each with its replacement. Every use left
becomes a finding that names the replacement, so you can follow the count down in each project. A design system team
can share the list in a preset.

Today, `pattern` covers a whole package (`import: "@acme/legacy"`) or a prop (`prop: "Button.kind"`), but not one
component of a package you still use. See [migrations](migrations.md).

## Prop usage

`rule-prop-usage` will count which props your design system components are given, to show what is safe to change or
remove. It will be off unless you turn it on, and record values only for the props you name, because text props can hold
private wording. Props passed with a spread (`{...props}`) will be counted as unknown.

## Build it today

You don't have to wait: you can write any of these today as a file or package of your own.
[Extending](extending.md) has working code for each type. A new file type also needs a loader that
converts it into something the rules read.
