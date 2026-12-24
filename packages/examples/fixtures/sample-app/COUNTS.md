# Hand counts

| File | ds | custom | other | ignored (not counted) | token | hardcoded (lines) | errors | warnings | penalty |
|---|---|---|---|---|---|---|---|---|---|
| src/App.tsx | 2 (Stack, Button) | 3 (Header, ProductCard, Report) | 0 | 2 (BrowserRouter, Link) | 0 | 0 | 0 | 0 | 0 |
| src/Card.tsx | 1 (PrimaryButton) | 1 (Badge) | 1 (Tooltip.Root) | 0 | 3 (11, 23, 24) | 3 (9, 10, 25) | 0 | 3 | 0.75 |
| src/Footer.tsx | 1 (Stack) | 0 | 0 | 0 | 2 (7, twice) | 0 | 0 | 0 | 0 |
| src/Header.tsx | 2 (UI.Box, UI.Text) | 0 | 1 (DatePicker) | 0 | 1 (7) | 1 (7) | 0 | 1 | 0.25 |
| src/Report.tsx | 1 (Table) | 1 (Footer) | 2 (LineChart, Line) | 0 | 1 (16) | 6 (10-15) | 1 (moment, line 1) | 6 | min(1, 2.5) = 1 |
| Total | 7 | 5 | 4 | 2 | 7 | 10 | 1 | 10 | 2 |

Files: 6 (5 under src, plus package.json). Checked files: 5.

- Adoption 7/16 = 0.4375
- Tokens 7/17 = 0.4118
- Compliance 1 - 2/5 = 0.6
- Overall 0.5 x 7/16 + 0.3 x 7/17 + 0.2 x 0.6 = 0.4623

Traps that must produce nothing: hex values in comments, `#123` in a comment, `href="#add"`, `0`, `"100%"`, DOM elements.

Assumptions not fixed by the spec: a pattern finding reports rule `pattern`; a component declared in the same file is custom; `borderColor` and `marginTop` are covered properties; a number such as `4` or `10` in a style object is hardcoded.
