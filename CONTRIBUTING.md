# Contributing to skill-compass

Thanks for helping. This guide covers setup, the workflow and what a pull request needs.

## Setup

Requirements: Node.js 22.12+ (see `.nvmrc`) and npm 10+.

```bash
npm ci          # installs dependencies and the lefthook git hooks
npm run dev     # http://127.0.0.1:3000/docs
npm run check   # format, lint, typecheck and tests: run before every push
```

## Workflow

1. Open or pick an issue, then branch from `main`: `feat/gap-analysis`, `fix/llm-timeout`.
2. Write a failing test first, then the code (see the rules in [`AGENTS.md`](AGENTS.md)).
3. Commit in small steps with [Conventional Commits](https://www.conventionalcommits.org/):
   `feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `chore:`, `ci:`. A git hook checks the format.
4. If the change carries out a design decision, log it in [`.worklog/README.md`](.worklog/README.md)
   and end each related commit with a `Decision: Dn` trailer.
5. Add a line to [`CHANGELOG.md`](CHANGELOG.md) under "Unreleased".
6. Open a pull request. CI, CodeQL, dependency review and the Claude code review run on it.

Never squash, rebase or force-push shared history: the work log links decisions to commits.
`main` is protected against force pushes and deletion.

## Code style

Prettier and ESLint (`typescript-eslint` strict, type-checked) are the source of truth;
`npm run lint:fix && npm run format` fixes most issues. Architecture rules are in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Coding agents

Agent contributions follow the same rules. Agent configuration lives in `AGENTS.md`,
`CLAUDE.md` and `.claude/`. Export redacted session logs with
`npx tsx scripts/export-session-logs.ts`.

## Code of conduct

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).
