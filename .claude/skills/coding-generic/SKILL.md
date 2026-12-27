---
name: coding-generic
description: Language-agnostic clean-code and TDD rules for writing or changing code. Load for any coding task; combine with coding-ts or coding-css.
---

# Generic coding rules

## Workflow

1. Read the code you touch and its callers first. Reuse existing helpers before writing new ones.
2. TDD for logic: write a failing test, run it, see it fail for the right reason, write the minimum code to pass, run again, then refactor with tests green.
3. Run the project gates before reporting done: `pnpm test`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build` (when types or build config are touched).
4. Fix root cause, not symptom. Grep all callers before editing shared code.

## Clean code

- Names reveal intent. No abbreviations, no `data`/`tmp`/`util`.
- Functions do one thing, stay short, take few parameters (3 max, else an object).
- Early returns over nesting. No flag parameters.
- No duplication: extract on the third repeat, not the second.
- No dead code, no commented-out code, no speculative features (YAGNI).
- Comments explain why, never what. Keep existing comments you were not asked to change.
- Pure functions for logic; side effects at the edges.
- Validate input at trust boundaries; handle errors explicitly. Never swallow them.
- Prefer stdlib / platform / installed deps over new dependencies.
- Keep diffs small and focused. No unrelated reformatting or renames.

## Tests

- One behavior per test; name states the behavior.
- Test public behavior, not implementation details. No mocking what you can run for real.
- Cover edge cases: empty, boundary, invalid input, error path.
- Tests are deterministic: no clock, randomness, or network without injection.

## Reporting

Say what changed, which tests prove it, and any gate you could not run.
