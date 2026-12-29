---
description: What is planned for Stile, and what you can already build yourself.
---

# Roadmap

Planned, **not built yet**. Each extension will be named for its type, `@stile/<type>-<name>` (community
packages `stile-<type>-<name>`), and the `plugins` hook will be renamed `hook`, with `plugins` still accepted.

| Type | Planned packages | Later |
| --- | --- | --- |
| Loader | `loader-mdx` | `loader-vue`, `loader-svelte` |
| Reporter | `reporter-sarif`, `reporter-markdown`, `reporter-webhook` | |
| Hook | `hook-owners` (owning team from `CODEOWNERS`) | |
| Preset | | `preset-next` |
| Store | | `store-postgres` |

## Prop usage

Retiring a prop or a value is built in: see [retire old components](how-to.md#retire-old-components). Counting every prop
your components are given isn't planned until people ask.

## Build it today

You don't have to wait: you can write any of these today as a file or package of your own.
[Extending](extending.md) has working code for each type. A new file type also needs a loader that
converts it into something the rules read.
