# CLAUDE.md

@AGENTS.md

## Claude Code specifics

- Hooks in `.claude/settings.json` format every file you edit and block writes to secret files. If a hook blocks you, fix the cause; don't work around it.
- Subagents: `code-reviewer` (run before each commit of non-trivial code) and `test-writer`.
- Slash commands: `/check` runs all quality gates and fixes failures; `/decision` logs a design decision.
- Workflow skills come from the `superpowers` plugin (brainstorming, writing-plans, test-driven-development, systematic-debugging, verification-before-completion). Use them.
- Before saying a task is done, run `npm run check` and show its result.
