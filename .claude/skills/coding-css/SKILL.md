---
name: coding-css
description: CSS rules for this repo (stylelint-config-standard, custom properties, native CSS first). Load when writing or editing .css or Vue <style> blocks.
---

# CSS rules

Apply with `coding-generic`. Lint: `pnpm run lint` (stylelint-config-standard) and `pnpm run format:check`. Stylelint only checks `.css` files; it does not lint Vue `<style>` blocks, so review those by hand against these rules.

## Structure

- Design tokens are custom properties on `:root` in `src/style.css` (`--bg`, `--accent`, `--radius`...). Reuse them; never hardcode a color or radius that has a token. Add a token only for a value used 2+ times.
- Native CSS first: custom properties, nesting, `grid`, `flex`, `clamp()`, `min()`, `:is()`, `:where()`, container queries. No preprocessors, no JS for layout.
- Low specificity: class selectors, no IDs, no `!important`, no deep descendant chains.
- Name classes by role (`.plot-controls`), not looks (`.red-box`). Kebab-case.
- Mobile-first; widen with `min-width` media queries. Use `rem`/`em`/`%`/`fr`; `px` only for borders and hairlines.
- One concern per rule block. Group by component, not by property type. No duplicated declarations; lift shared ones to a shared class or token.

## Quality

- Respect `prefers-reduced-motion`; keep animations to `transform`/`opacity`.
- Visible `:focus-visible` styles; never `outline: none` without a replacement.
- Contrast meets WCAG AA. Touch targets at least 44px.
- Use logical properties (`margin-inline`, `padding-block`) where direction matters.
- Delete unused rules; no commented-out CSS.

## Verify

- `pnpm run lint`, `pnpm run format:check`.
- Layout change: check narrow and wide viewports in `pnpm run dev`.
