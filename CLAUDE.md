# Project Instructions for AI Agents

This file provides instructions and context for AI coding agents working on this project.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:cdcea925 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for durable project facts — not per-tool memory files, which fragment across accounts; keep per-operator preferences in your harness's own memory

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->


## Coding

- **Planning, research, review: do it yourself. Writing code: delegate to a coder agent** (Agent tool, `subagent_type`), never write it inline.
  - `coder-ts` for `.ts`/`.vue`, `coder-css` for `.css` and `<style>`, `coder-generic` for everything else.
  - Task touching several kinds: one coder per kind, or split the task.
  - Coders run on Haiku and preload skills `coding-generic` plus `coding-ts` / `coding-css` (`.claude/skills/`). Give them a precise brief: goal, files, acceptance criteria, relevant context. Review their diff and rerun gates.
- **TDD is mandatory for logic changes**: failing test first (see it fail), minimal code to pass, then refactor green. Bug fix starts with a test reproducing the bug. Pure style/markup/docs changes are exempt.
- Gates before done: `pnpm test`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`.

## Branches & Pull Requests

- Every change, feature and bugfix goes on a new branch off `master` (the GitHub default branch), never directly on `master`.
- Work in a git worktree, one per branch: `git worktree add ../sumeral-<topic> -b <branch> origin/master`, then `pnpm install --frozen-lockfile --ignore-scripts` there. Other sessions share the main checkout, so never switch branches, stash or reset in it. Give subagents the worktree path. Remove the worktree (`git worktree remove`) once its PR is merged.
- Every branch is pushed and opened as a pull request on GitHub (`gh pr create`) so CodeRabbit can review it. Work is not done until the PR exists.
- Address CodeRabbit's review comments on the same branch before merging.
- When merging, write the merge commit message yourself; never accept GitHub's default (the branch's commit list). Use `gh pr merge <n> --squash --subject "<subject>" --body "<body>"`:
  - Subject: imperative, under 72 characters, says what the PR does overall, ends with `(#<n>)`.
  - Body: a short paragraph on what changed and why, then bullets for the notable parts. Name the beads issues it closes (e.g. `Closes sum-uhg`) and any follow-ups left open.
  - End the body with the `Co-Authored-By` trailer given for commits in this session.
- This rule is the standing authority to create branches, push them and open PRs. It does not authorize merging, and it does not authorize committing or pushing to `master`.

## Build & Test

_Add your build and test commands here_

```bash
# Example:
# pnpm install
# pnpm test
```

## Architecture Overview

_Add a brief overview of your project architecture_

## Conventions & Patterns

- Add a CHANGELOG.md entry (## title (#pr), user-facing bullets, newest first) for every user-visible PR.

_Add your project-specific conventions here_
