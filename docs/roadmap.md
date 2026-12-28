---
description: What is planned for Stile, and what you can already build yourself.
---

# Roadmap

Planned, **not built yet**. Each extension will be named for its type, `@stile/<type>-<name>` (community
packages `stile-<type>-<name>`), and the `plugins` hook will be renamed `hook`, with `plugins` still accepted.

| Type | Planned packages | Later |
| --- | --- | --- |
| Loader | `loader-mdx` | `loader-vue`, `loader-svelte` |
| Rule | `rule-a11y` | `rule-prop-usage` |
| Reporter | `reporter-sarif`, `reporter-markdown`, `reporter-webhook` | |
| Hook | `hook-owners` (owning team from `CODEOWNERS`) | |
| Preset | | `preset-next` |
| Store | | `store-postgres` |

## Prop usage

`rule-prop-usage` will count which props your design system components are given, to show what is safe to change or
remove. It will be off unless you turn it on, and record values only for the props you name, because text props can hold
private wording. Props passed with a spread (`{...props}`) will be counted as unknown.

## Build it today

You don't have to wait: you can write any of these today as a file or package of your own.
[Extending](extending.md) has working code for each type. A new file type also needs a loader that
converts it into something the rules read.
