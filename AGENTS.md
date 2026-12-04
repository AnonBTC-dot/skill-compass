# AGENTS.md

Instructions for any coding agent working in this repository (Claude Code reads it through
`CLAUDE.md`). Humans: see `README.md`.

## What this is

`skill-compass` is a TypeScript/Node.js service that turns a developer's current skills and a
goal into a step-by-step learning path. Built for the Proxify Hackathon 2026 "Go beyond your
stack". The brief is in `docs/CHALLENGE.md`; the architecture in `docs/ARCHITECTURE.md`.

## Commands

| Task                                   | Command                                            |
| -------------------------------------- | -------------------------------------------------- |
| Install                                | `npm ci`                                           |
| Dev server (reload)                    | `npm run dev` then open http://127.0.0.1:3000/docs |
| All checks (run before you say "done") | `npm run check`                                    |
| One test file                          | `npx vitest run src/domain/skill-graph.test.ts`    |
| Build                                  | `npm run build`                                    |

## Rules

1. **Test first.** Write or update a failing Vitest test, then the code. Every bug fix gets a regression test.
2. **Keep `domain/` pure.** No I/O, no SDKs, no imports from `infra/` or `http/`.
3. **Parse at the boundary.** HTTP input, env vars, JSON files and LLM output go through a zod schema. Never cast unknown data with `as`.
4. **The LLM can always fail.** Code that calls the `LlmClient` port must handle timeout, error, refusal and invalid output, fall back to a deterministic answer, and say which source answered.
5. **Idiomatic modern TypeScript.** ESM imports with `.js` suffix, `import type` for types, `readonly` by default, discriminated unions over flags, no `any`, no non-null `!`, no default exports except config files.
6. **Never handle secrets.** Don't read, print or commit `.env`, API keys or tokens. Config comes from `src/config.ts`.
7. **Small commits, conventional messages** (`feat:`, `fix:`, `test:`, `chore:`, `docs:`, `refactor:`).
8. **Log decisions.** A real design choice gets an entry `Dn` in `.worklog/README.md` in the same commit as its first code, and every commit carrying it out ends with a `Decision: Dn` trailer. Use the `log-decision` skill. Never squash, rebase or force-push.

## Hooks

Hooks in `.claude/hooks/` must stay dependency-free (Node.js built-ins only, Node 18+) and run
through `run-node.sh`, which skips with exit 0 when Node.js is missing or too old. Only exit
code 2 (block) may stop a tool call. Cover hook behaviour in `test/hooks.test.ts`.

## When unsure

Prefer the simplest thing that keeps the five core capabilities working on screen: skill
profile, gap analysis, learning path, progress check, agent feature. Ask before adding a dependency.
