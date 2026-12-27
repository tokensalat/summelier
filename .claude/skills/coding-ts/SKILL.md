---
name: coding-ts
description: TypeScript and Vue 3 rules for this repo (strict types, node:test, Pinia, Vue SFC). Load when writing or editing .ts or .vue files.
---

# TypeScript rules

Apply with `coding-generic`. Project: Vue 3 + Pinia + Vite, ESM, Prettier (no semicolons, single quotes, width 100), ESLint, `vue-tsc`.

## Types

- `strict` is on. No `any`; use `unknown` and narrow. No `!` or `as` unless commented why.
- Model with discriminated unions, `readonly`, and `as const` over enums and loose strings.
- Annotate exported function signatures; let inference handle locals.
- `interface` for object shapes that extend; `type` for unions and aliases.
- Use `import type` for type-only imports.

## Style

- `const` by default; no `var`; no mutation of arguments.
- Small pure functions in `.ts` modules (see `engine.ts`, `graph.ts`); components stay thin.
- Array methods (`map`/`filter`/`reduce`) over index loops when clearer. Optional chaining and `??` over manual checks.
- Throw `Error` subclasses or return typed results; never throw strings.
- Named exports for modules. Default exports only where a tool requires one (`vite.config.ts`, `eslint.config.js`, Vue SFCs).

## Vue

- `<script setup lang="ts">`, typed `defineProps`/`defineEmits`.
- Logic in composables or Pinia stores (`src/stores/`), not in templates.
- `computed` for derived state; `watch` only for side effects.
- Clean up listeners/timers in `onUnmounted`.
- Accessible markup: labels for inputs, buttons for actions.

## Tests (TDD)

- Tests live in `test/` mirroring `src/` (`test/foo.test.ts` for `src/foo.ts`). Use `node:test` + `node:assert/strict`.
- Run one file: `node --test test/foo.test.ts`. Run all: `pnpm test`.
- Gates: `pnpm run lint`, `pnpm run format:check`, `pnpm run build`.
- Library APIs (Vue, Pinia, mathjs, Vite): check current docs via Context7 before using unfamiliar API.
