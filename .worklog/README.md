# Work log

Record the decisions that shaped your solution, and why you made them. Pick real choices you had to weigh, not every small step. Judges and reviewers read this alongside your code, demo and agent files.

Keep it short: a few lines per field is enough. Don't put your name or other personal details in this file.

## Linking decisions to your git history

Each decision has an ID `Dn`, is logged in the same commit as its first code, and every commit that carries it out ends with a `Decision: Dn` trailer. History is never squashed, rebased or force-pushed. Check with `git log --grep="Decision: D4" --oneline`. One exception: on day 3 a session-log export leaked personal and unrelated client details, so the two commits that added and removed it were cut from `main` with one force-push; nothing else was rewritten.

## About your build

|                                 |                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| Stack you built in              | TypeScript (Node.js 22 LTS)                                                          |
| Interface (API, CLI, UI, other) | REST API (OpenAPI docs) + small web UI for the demo                                  |
| Coding agent(s) and model(s)    | Claude Code (Claude Opus 5.5)                                                        |
| LLM used in the agent feature   | Claude via the official Anthropic TypeScript SDK                                     |
| Extensions built, if any        | What to study (D12); live agent monitor, chaos mode, coach chat, quiz, exports (D14) |

## Decisions

### D1. Strict TypeScript toolchain on Node 22 LTS, set up before any feature code

- **When:** day 1
- **Area:** tooling
- **Context:** judges score how idiomatic the code is in a stack that is new to me, and most of the code will be written by an agent. I need the toolchain to catch non-idiomatic or unsafe code before I do.
- **Options considered:** plain `tsc` + defaults; `strict` TS with ESLint recommended; `strict` plus the extra flags (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`) with typescript-eslint `strictTypeChecked`.
- **Choice:** the strictest option, ESM (`"type": "module"`, `NodeNext`), Prettier, Vitest with a coverage gate, `tsx` for dev. TypeScript pinned to 6.0 because typescript-eslint does not support the new 7.x native compiler yet.
- **Why:** the type checker and linter become guardrails the agent has to satisfy on every change. Trade-off: more friction when writing code, and the newest TS release is skipped for ecosystem compatibility.
- **Agent's role:** I asked the agent to propose the config and check current package versions; I steered it away from TS 7 after it found the peer-dependency conflict.
- **Commits:** 3838846
- **Looking back:** Worth it. Strict types and lint caught real bugs the agent introduced (optional chains, unsafe casts) before tests ran. Pinning TypeScript ~6.0 was right: typescript-eslint did not support 7 during the build.

### D2. Fastify + zod in a ports-and-adapters layout

- **When:** day 1
- **Area:** architecture
- **Context:** the service needs an API judges can try, a demo UI, persistence and an LLM that may fail. Code must read as idiomatic modern Node/TypeScript.
- **Options considered:** Express with hand-written validation; NestJS (decorators, DI container); Fastify with zod schemas and plain functions.
- **Choice:** Fastify 5 with `fastify-type-provider-zod`: one zod schema gives runtime validation, static types and the OpenAPI docs at `/docs`. Code split into `domain` (pure), `application`, `infra`, `http`; `buildApp()` receives its dependencies.
- **Why:** less framework magic than NestJS, which suits a five-day build and makes the domain easy to test without I/O. Trade-off: I wire dependencies by hand instead of using a DI container.
- **Agent's role:** the agent proposed the layout and wrote the skill-graph module test-first; I asked it to validate the starter-kit JSON at load time (duplicates, dangling parents, cycles) instead of trusting it.
- **Commits:** 72518a7
- **Looking back:** Worth it. Hand-wiring dependencies cost a few lines in `composition.ts` and made every adapter swappable in tests: the fault-injecting and scripted LLM clients drop in without a container.

### D3. Agent setup: AGENTS.md as the single source, guard-rail hooks, superpowers workflow

- **When:** day 1
- **Area:** agent setup
- **Context:** the agent writes most of the code in a stack I don't use daily. I don't want to correct the same mistake twice, and my agent configuration is part of the submission.
- **Options considered:** a long CLAUDE.md only; copy a large public config wholesale (for example everything-claude-code); a short AGENTS.md with project rules, imported by CLAUDE.md, plus hooks and a vetted workflow plugin.
- **Choice:** `AGENTS.md` (tool-agnostic rules) imported by `CLAUDE.md`; hooks that format every edit and block writes to secret files or key-like content; `code-reviewer` and `test-writer` subagents; a `log-decision` skill; the `obra/superpowers` plugin for brainstorm → plan → TDD → verify; a script that exports redacted session logs.
- **Why:** rules the agent must follow live in one place, and hooks enforce what prose cannot. Superpowers is widely used and adds discipline (test-first, verification before "done") without bloating context. Trade-off: one more plugin to install.
- **Agent's role:** the agent researched public configs and drafted these files; I chose to keep the rules short rather than import a large third-party rule set.
- **Commits:** 9c55bdf
- **Looking back:** Mostly right. Short rules plus hooks held up across many sessions; the agent rarely broke a rule twice. What I'd change: the agent setup itself cannot be edited by the agent in some modes, so plan config changes as human steps.

### D4. Quality gates run in three places: agent hooks, git hooks and CI

- **When:** day 1
- **Area:** testing, tooling
- **Context:** the code has to be idiomatic and safe even when I don't read every line the agent writes, and the git history has to link back to this log.
- **Options considered:** CI only; git hooks only; agent hooks + git hooks (lefthook) + GitHub Actions.
- **Choice:** all three. Lefthook runs Prettier, ESLint and `tsc` before each commit and checks Conventional Commit headers and `Decision: Dn` trailers. GitHub Actions runs format, lint, typecheck, tests with an 80% coverage gate and build on Node 22 and 24, plus a gitleaks secret scan. Dependabot keeps dependencies current. A multi-stage Dockerfile runs it anywhere.
- **Why:** problems surface at the cheapest point: the agent sees them on edit, I see them on commit, judges see a green badge. Trade-off: slightly slower commits.
- **Agent's role:** the agent wrote the workflow, hooks and the commit-message checker with tests; I asked for the trailer check so the work log can't drift from the history.
- **Commits:** c2f46e6, 3112ec6
- **Looking back:** Worth it. Three layers felt redundant on day 1, but each caught something the others missed (a format slip locally, a Node 24 difference in CI). CI stayed green on every push to main.

### D5. Hooks degrade gracefully when Node.js is missing on the scoring machine

- **When:** day 1
- **Area:** agent setup
- **Context:** the organisers confirmed the Node.js version on the machine that evaluates agent configs is not fixed. A hook that crashes there would make my agent setup look broken.
- **Options considered:** shell-only hooks (no Node); Node hooks called directly; Node hooks behind a POSIX `sh` wrapper that checks for Node 18+ and exits 0 if it is missing.
- **Choice:** the wrapper (`.claude/hooks/run-node.sh`). Hooks use only Node built-ins, tolerate malformed input, and the formatter uses the local Prettier only (no network download). Only exit code 2 (block) is passed through. The service itself requires Node 22.12+, pinned in `.nvmrc` and `engines` and enforced by `engine-strict`, and the README lists it.
- **Why:** keeps the hooks in the same language as the project while never failing the session. Trade-off: on a machine without Node the secret guard is skipped, so the `permissions.deny` rules in settings remain the backstop.
- **Agent's role:** I passed on the organisers' answer; the agent wrote the wrapper and tests that run it with Node removed from `PATH`.
- **Commits:** c662073
- **Looking back:** Right call given the organizer's answer that the scoring machine's Node version is unknown. Cheap to build, and covered by tests so it never silently stopped working.

### D6. Adopt the repository conventions of large open-source TypeScript projects

- **When:** day 1
- **Area:** tooling, project hygiene
- **Context:** the repo is public and part of a portfolio, so a reviewer should find what they expect from a mature project: how to contribute, how to report a vulnerability, how changes are reviewed and released.
- **Options considered:** keep only README + LICENSE; copy a large project's `.github` wholesale; adopt the common subset found in projects such as microsoft/vscode, n8n and fastify, plus GitHub's community-standards checklist and OpenSSF Scorecard practices.
- **Choice:** the common subset: CONTRIBUTING, SECURITY (private vulnerability reporting), CODE_OF_CONDUCT (Contributor Covenant 2.1), CHANGELOG (Keep a Changelog), issue forms, PR template with a decision-log field, CODEOWNERS, `.gitattributes`. Workflows gain CodeQL, dependency review (blocks vulnerable or GPL/AGPL deps) and a Claude Code review on every PR that skips itself when no API key is set. All actions are pinned to commit SHAs with least-privilege `permissions`; Dependabot groups action updates. `main` is protected against force pushes and deletion.
- **Why:** each file answers a question a reviewer or contributor would otherwise ask, and SHA pinning plus scoped tokens are the supply-chain baseline. Trade-off: more files to keep current for a five-day project; Dependabot handles the action pins.
- **Agent's role:** I asked the agent to study the most-starred TypeScript repos and audit ours. It proposed the list; I asked it to also settle the open Dependabot PRs (merged the checkout bump, closed the gitleaks and TypeScript 7 ones with reasons).
- **Commits:** bfe2fb4
- **Looking back:** Partly worth it. CodeQL, SHA-pinned actions and Dependabot cost little. Some settings (rulesets, topics) could only be set by hand in the GitHub UI, which I should have planned for from the start.

### D7. Take feature ideas from similar projects, write all code ourselves

- **When:** day 1
- **Area:** product
- **Context:** I wanted the best features from existing learning-path tools. The most-starred one (roadmap.sh, ~373k stars) is licensed for personal use only, and the rules allow public libraries and templates, not someone else's app.
- **Options considered:** fork roadmap.sh (licence forbids it); start from a small MIT app such as ai-roadmap-generator (JavaScript/Next, and judges would see code that isn't ours); study several projects and re-implement their ideas.
- **Choice:** ideas only, listed with their source in `docs/FEATURES.md`. We added what the brief suggests and none of them do: credit for transferable skills, an agent that debates step order, a standup-sized mode, and a visible LLM fallback.
- **Why:** it keeps the code ours and idiomatic and respects licences, and the feature set still comes from proven products. Trade-off: more to build in five days.
- **Agent's role:** the agent searched GitHub by stars and read the licences. I made the call to re-implement and not reuse code.
- **Commits:** 28f64a8
- **Looking back:** Right. Taking only ideas kept the repo clean of licensing questions, and the ideas (step status, quiz to complete, coach chat) became the strongest extensions.

### D8. A transparent, deterministic planning model under the LLM

- **When:** day 1
- **Area:** architecture, data
- **Context:** gap analysis and the path must be correct and testable, and must keep working when the LLM is down.
- **Options considered:** let the LLM produce the whole plan; a deterministic planner that the LLM can only explain and reorder.
- **Choice:** a pure planner in `src/domain/`. Graph parents are prerequisites at level 2. Roles in `data/roles.json` set target levels. Hours per level are 4, 8, 14, 24 and 40, discounted by transferable skills (same parent or family in `data/skill-families.json`) and by years of experience. Paths are ordered topologically. Progress keeps step status across replans.
- **Why:** reproducible results, unit tests without mocks, and a fallback that is always there. Trade-off: the hour table is a heuristic, which is why the agent explains and adjusts it instead of replacing it.
- **Agent's role:** the agent wrote the modules test-first. I chose the numbers to stay conservative and asked that finished work never be lost on replanning.
- **Commits:** 728e4ac, 7079bbb
- **Looking back:** The best decision of the build. A deterministic planner made every feature demoable without a key and gave the agent a solid baseline to improve on, instead of the LLM being the product.

### D9. SQLite with one validated JSON document per learner

- **When:** day 1
- **Area:** data
- **Context:** profiles, paths and progress must survive a restart, and judges must be able to run the service with one command.
- **Options considered:** in-memory only; PostgreSQL in Docker; SQLite through `better-sqlite3` or the experimental `node:sqlite`; normalised tables or a JSON document per learner.
- **Choice:** `better-sqlite3`, one row per learner holding `{ profile, path }` as JSON, parsed with zod on every read, plus versioned migrations through `user_version`. The repository sits behind a `LearnerRepository` port with an in-memory version for tests.
- **Why:** no database to install, mature and synchronous (simple code), and the document matches how the service reads data: always a whole learner. `node:sqlite` still prints experimental warnings on Node 22. Trade-off: no cross-learner queries, which the brief does not need.
- **Agent's role:** the agent proposed the port and both implementations. The `code-reviewer` subagent found that Fastify's own 400 errors were turned into 500s and that a reorder with duplicate ids was accepted; both were fixed with regression tests before this commit.
- **Commits:** f3d4811
- **Looking back:** Good enough for a demo and very easy to test. With more time I'd add migrations for the document schema; zod parsing on read made schema drift visible instead of silent.

### D10. The agent can always fail: time budget, retries, circuit breaker and a deterministic twin for every feature

- **When:** day 1
- **Area:** agent setup, architecture
- **Context:** judges score how the agent feature behaves when an LLM call fails. The agent must do real work (read a job posting, coach each step, argue about order) and never break the service.
- **Options considered:** call the SDK directly in routes and catch errors; rely on the SDK's built-in retries; a port (`LlmClient`) with a resilience wrapper and a deterministic fallback per feature.
- **Choice:** `ResilientLlm` wraps any `LlmClient` with one time budget for all attempts (enforced even if a client ignores its abort signal), jittered retries only for transient kinds, and a circuit breaker that counts service failures only. The Claude adapter uses structured outputs validated by zod, with `z.enum` built from the skill graph or the step ids so the model can only name things that exist, plus server-side refusal fallbacks. Every feature has a twin in `domain/coaching.ts`, and every response carries `meta.source` (`llm` or `fallback`) with a fixed reason. Prerequisite rules overrule the LLM in the order debate. A fault-injection decorator (env `LLM_FAULT` or header `x-llm-fault`, which is off in production) shows each failure live.
- **Why:** the service stays fully usable with no key, a slow model or garbage output, and the UI can say honestly who answered. Trade-off: fallback answers are plainer than the LLM's.
- **Agent's role:** the agent built the layers test-first with a scripted fake LLM. The `code-reviewer` subagent found that user-caused failures could open the shared breaker, that the fault header was open to anyone, that the budget relied on the adapter, and that user text could close its prompt tags. All four were fixed with tests.
- **Commits:** d24c650
- **Looking back:** Worth it, and it is what the video shows best. The time budget plus circuit breaker made failures fast and visible; fault injection turned "handles failure" from a claim into something you can click.

### D11. A no-build web UI served by the same process

- **When:** day 1
- **Area:** interface
- **Context:** the demo video must show all five capabilities in under three minutes, and judges may run it locally with one command.
- **Options considered:** Swagger UI only; a React/Vite front end; plain HTML, CSS and `// @ts-check` JavaScript served by `@fastify/static`.
- **Choice:** one static page in `public/` with numbered sections (profile, gaps, path, progress, agent), a learner switcher, an LLM fault selector and a banner that says whether Claude or the fallback answered.
- **Why:** no second toolchain, no build step and nothing extra to review; the API stays the product and the page is a thin client. Trade-off: no component tests for the page, so it is verified end to end in a headless browser instead.
- **Agent's role:** the agent wrote the page and drove it in a headless browser. That run showed a planning bug: a JavaScript developer got no discount for TypeScript, its child skill. The fix (parent transfer) went in under D8. The `code-reviewer` subagent found four UI error-handling bugs, fixed before the commit.
- **Commits:** see `git log --grep="Decision: D11"`
- **Looking back:** Right for the deadline. No build step meant zero tooling for the UI and instant reloads; `// @ts-check` caught most of what a bundler would. A larger UI would need components and a build.

### D12. Curated study topics per skill, personalised by the agent

- **When:** day 2
- **Area:** data, agent setup, interface
- **Context:** testing the UI, the user asked whether a step tells you what to study or only tracks progress. It only tracked progress, which makes the path hard to act on.
- **Options considered:** let the LLM write the syllabus and links; link out to a third-party roadmap; a curated guide per skill (official docs link plus eight topics, basic to advanced) that the LLM annotates.
- **Choice:** `data/study-guides.json` covers all 100 skills, validated against the graph at startup. Eight topics spread over levels 1–5, so a step shows only the topics between its current and target level. The agent may only pick topic titles from that list (`z.enum`), adding an intro, a tip per topic and a project; links never come from the LLM. Ticked topics are stored on the step and survive replanning.
- **Why:** the checklist stays stable and testable, there are no made-up links, and the agent still personalises the content. If the LLM fails, the plan still works. Trade-off: the 100 guides are hand-written and will need upkeep.
- **Agent's role:** the agent wrote the guides and the feature test-first. While adding it, a test showed the coach reported `invalid_output` instead of `not_needed` when every step was done; fixed here.
- **Commits:** see `git log --grep="Decision: D12"`
- **Looking back:** Worth it. Curated topics with real docs links kept the fallback useful; the agent only reorders and adds tips, so a bad LLM answer can't break the study list.

### D13. Redesign the UI as a trail map, still without a build step

- **When:** day 2
- **Area:** interface
- **Context:** the user found the first UI ugly. The demo video is judged in seconds, so the page must look finished and make progress obvious.
- **Options considered:** adopt a component library (shadcn/ui, MUI, daisyUI, the most-starred UI repos); add Tailwind and a bundler; keep plain HTML/CSS/JS and design a proper visual system by hand.
- **Choice:** plain files, one idea: the learning path as a trail on a topographic map. A forest-green hero draws the route in SVG (stations filled as you go, the current one pulsing, labels that never collide), with progress figures that count up. Below, the steps are a vertical route with numbered trail-blaze markers, status colours, and a study panel that unfolds. Fraunces and Public Sans (after a pass with Anthropic's frontend-design skill, which flags Inter and big-number hero stats as generic: the figures became a routed trail sign over contour lines and paper grain), light and dark themes from one set of tokens, line icons instead of emoji, toasts for errors, and every animation turned off under `prefers-reduced-motion`. Later, on the user's request for charts: a "When you'll finish" burndown with milestones per step and a what-if slider for daily minutes (colours checked for colour-blind separation and contrast in both themes, with a table view and keyboard crosshair), and a confetti burst when a step is done.
- **Why:** a component library would add React and a build only to restyle a small page; the design system ideas (tokens, states, motion rules) carry over without the dependency. Trade-off: the fonts load from Google Fonts, with system fallbacks when offline.
- **Agent's role:** the agent researched the top UI repos and design-system guidance, wrote the design, then checked it in a headless browser at 1366px and 390px, light and dark. Those screenshots caught oversized icons, overlapping map labels and a progress bar showing before any plan existed.
- **Commits:** see `git log --grep="Decision: D13"`
- **Looking back:** Worth it for the demo. Applying the frontend-design skill late still paid off: a distinct identity (serif type, trail sign, contour texture) reads better on video than a generic dashboard. I'd start from a design brief next time.

### D14. Show the agent working, and failing, instead of only claiming it

- **When:** day 2
- **Area:** agent setup, interface, product
- **Context:** with the core done, I asked what would make the entry stand out. Judges score how the agent handles LLM failure, mostly from a three-minute video, and every entry will claim resilience.
- **Options considered:** polish only; more planner features; extensions that make the agent's behaviour visible and let a learner act on the plan: a live call monitor with a chaos switch, a coach chat that acts through guarded tools, a quiz to verify a step, Markdown and calendar exports.
- **Choice:** all four, each with a deterministic fallback and `meta.source`. `ResilientLlm` journals every call (attempt failures, latency, who answered) for a live Agent monitor at `GET /api/agent/calls`, and a `chaos` fault fails 40% of attempts. The chat lets the LLM propose tool calls that code checks against the plan's rules and applies only to steps the message names. The quiz keeps answers on the server; only an LLM-written quiz can mark a step done. Exports are pure functions: Markdown and floating-time iCalendar.
- **Why:** a viewer sees retries, fallbacks and the circuit breaker happen in seconds, which proves D10 better than any description. Trade-off: more surface to test before the deadline.
- **Agent's role:** the agent proposed the list and I chose all four. The `code-reviewer` subagent ran on each feature and caught real bugs, all fixed with tests: the monitor went blank after a restart, the fallback chat marked two steps with one status word, and the fallback quiz leaked its answers through each question's topic.
- **Commits:** see `git log --grep="Decision: D14"`
- **Looking back:** Worth it. The monitor and chaos mode make resilience visible in seconds. Guardrails (only an LLM-written quiz can mark a step done, chat actions limited to steps named in the message) kept the agent useful without letting it act on its own.

## Anything else

Optional: known limitations, shortcuts you took because of the five-day window, or what you'd build next.
