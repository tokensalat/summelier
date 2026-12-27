# Summelier

> _Nachgerechnet und originalverkorkst in Massachusetts._
>
> – frei nach Loriot

[![CI](https://github.com/tokensalat/summelier/actions/workflows/ci.yml/badge.svg)](https://github.com/tokensalat/summelier/actions/workflows/ci.yml)
[![coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fsummelier.app%2Fcoverage.json)](https://github.com/tokensalat/summelier/actions/workflows/ci.yml)

**Live: <https://summelier.app/>** (installable as an app from the browser)

Mathematics in your pocket: an installable (PWA) calculator that gives both a numeric result and a simplified symbolic result, rendered with KaTeX.

Type an expression such as `x^2 + 2x + x^2` or `sqrt(2)*3`. Each entry in the history shows the parsed input, the numeric value (when the expression has no free variables) and the simplified symbolic form.

Units are written after a number, such as `3 km + 20 @m` or `90 min to @h`; a single-letter unit is written with `@` so that a bare letter stays a variable: `3 @m`, `10 km/@h`, `@m/@s^2`. A bare letter is always a variable, so `solve(2x+a=4b, a)` solves for `a`, and `3m` with no value for `m` gives `3m` with a hint to write `3 @m`.

`=` follows one rule: a plain name on the left defines it (`x = 2+4`, listed in the Vars tab and usable afterwards); anything else is an equation, checked if it has no unknowns (`2+4 = 6` → true) or solved if it has one (`2+4 = x` → `x = 6`, `x^2 = 4` → `x ∈ {2, -2}`). math.js is the only parser and owns the variables; Compute Engine only receives converted expressions. With **Store solutions** switched on (Settings tab, off by default), an equation with a single solution also defines its unknown.

On the Calc tab, type these commands each on its own in the input: `diff(expr [, var])`, `expand(expr)`, `factor(expr)`, `integrate(expr [, var])`, `integrate(expr, [var,] a, b)`, `limit(expr, [var,] point)` (point may be `Infinity` or `-Infinity`), and `solve(lhs = rhs [, var])`. The variable may be left out: `x` is used whenever it is written, otherwise the only unknown is; naming it in `solve` lets the other unknowns stay as parameters. `factor` and `expand` take one expression with a variable in it, such as `factor(x^2-1)` or `expand((x+1)^2)`. Unsupported input gives an error with a hint. `diff` of a list is still math.js's differences.

History (last 200 entries) and variables are saved in `localStorage` and restored on the next visit; **Clear** empties the history and keeps the variables.

**Keys:** Enter evaluates, Shift+Enter adds a line, Up/Down browse earlier inputs, and Ctrl+R opens a fuzzy-finder-style search over them (Ctrl+R or Up/Down move through matches, Enter picks one into the input, Esc closes; each match is tagged `expr`, `def`, `eq` or `error`).

## Stack

- [Vue 3](https://vuejs.org/) + [Pinia](https://pinia.vuejs.org/), TypeScript, [Vite](https://vite.dev/)
- [math.js](https://mathjs.org/) for parsing and numeric evaluation
- [Compute Engine](https://cortexjs.io/compute-engine/) for symbolic simplification and solving
- [KaTeX](https://katex.org/) for rendering
- [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) for offline use and installation

## Color scheme

Light pastel. Pastels are used for fills (tabs, chips, buttons) and are always paired with a dark ink of the same hue, since pastel text on white fails contrast. Tokens live in `src/style.css`.

| Role           | Color                                                                                                 | Ink / use                                |
| -------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Background     | `#f7f5fb`                                                                                             | lavender-tinted white; panels are `#fff` |
| Text / dim     | `#2a2640` / `#6b6785`                                                                                 | body / secondary                         |
| Accent (blue)  | `#a8c7fa`                                                                                             | Enter button, focus ring; ink `#1f3a6b`  |
| Numeric (mint) | `#b5ead7`                                                                                             | numeric result chip; ink `#1d5c47`       |
| Error (rose)   | `#ffd1d6`                                                                                             | error chip; ink `#8a1c2b`                |
| Tabs           | Calc `#a8c7fa`, Graph `#b5ead7`, Matrix `#fdb7d0`, Vars `#d4c1f5`, Docs `#fff3b0`, Settings `#dfe2ea` | one hue per tab; active tab filled       |

## Development

```sh
pnpm install
pnpm run dev       # start dev server
pnpm run build     # type-check and build to dist/
pnpm run preview   # serve the production build
pnpm test          # tests (node:test)
pnpm run coverage  # tests + line/branch coverage (CI publishes the line % as the badge)
pnpm run lint      # ESLint (TS, Vue) + Stylelint (CSS); lint:fix to autofix
pnpm run format    # Prettier; format:check to verify
```

Node 26 is required; the version is pinned in `.nvmrc`.

### WebKit on RHEL/AlmaLinux

The WebKit browser needs glibc 2.38, but AlmaLinux 9 ships 2.34, so the `ios` Playwright project cannot run natively there. `pnpm run e2e:ios` runs it inside Playwright's Ubuntu image instead. This requires `podman` on the host.

## License

[MIT](LICENSE). Dependencies keep their own licenses (MIT and Apache-2.0).
