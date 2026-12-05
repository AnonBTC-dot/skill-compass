# skill-compass

[![CI](https://github.com/AnonBTC-dot/skill-compass/actions/workflows/ci.yml/badge.svg)](https://github.com/AnonBTC-dot/skill-compass/actions/workflows/ci.yml)
[![CodeQL](https://github.com/AnonBTC-dot/skill-compass/actions/workflows/codeql.yml/badge.svg)](https://github.com/AnonBTC-dot/skill-compass/actions/workflows/codeql.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.12-339933?logo=node.js&logoColor=white)](.nvmrc)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Tell it what you know and where you want to go. It tells you what's missing, the order to
learn it in, how long each step takes, and keeps track as you go. An LLM coach personalises
the path, and the service keeps working when the LLM doesn't.

Built for the Proxify Hackathon 2026, **"Go beyond your stack"**.

**Stack: TypeScript on Node.js 22 LTS** (Fastify 5, zod, Vitest).

**Demo video (under 3 minutes):** [watch on Google Drive](https://drive.google.com/file/d/1pcmaElUpC_A6nbrdGbTBxzE_6d8zyrqF/view?usp=sharing)

- [Core capabilities](#core-capabilities)
- [Run it locally](#run-it-locally)
- [The LLM: what it does and how to set it up](#the-llm-what-it-does-and-how-to-set-it-up)
- [Develop](#develop)
- [How this was built with agents](#how-this-was-built-with-agents)
- [Contributing](#contributing)
- [License](#license)

## Core capabilities

| Capability                                                                               | Where                                                               |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Skill profile**: skills with levels 1–5, years of experience, daily time               | `POST /api/learners`, section 1 of the UI                           |
| **Gap analysis** from `data/skills.json`, with prerequisites and transfer                | `GET /api/learners/:id/gaps`; add or remove skills with `PATCH`     |
| **Learning path** in dependency order with hours per step                                | returned with every learner, section 3                              |
| **Progress check**: done, next step, ETA, replanning that keeps your status              | `GET /api/learners/:id/progress`, `PUT …/steps/:stepId`             |
| **Agent** (Claude): job posting to goal, step coach, argue about the order               | `/api/agent/goal-from-text`, `/api/learners/:id/coach`, `…/debate`  |
| **What to study** (extension): topics per level, official docs, tick-off list            | open a step in the UI, `POST /api/learners/:id/steps/:stepId/study` |
| **Coach chat** (extension): tell it your progress; it edits the plan via checked tools   | `POST /api/learners/:id/chat`                                       |
| **Agent monitor** (extension): every LLM call live, retries, circuit breaker, chaos mode | click the status pill, `GET /api/agent/calls`                       |
| **Step quiz** (extension): three questions on a step; passing verifies it                | "Verify with a quiz" in a step, `POST …/steps/:stepId/quiz`         |
| **Exports** (extension): Markdown checklist and daily study blocks for your calendar     | buttons above the route, `GET …/export.md`, `GET …/export.ics`      |

The agent never breaks the service. Every agent call has a deterministic fallback, a single
time budget, retries for transient errors and a circuit breaker, and every response says who
answered in `meta.source` (`llm` or `fallback`) and why. No API key? Everything still works,
and the UI says the built-in planner answered.

### Try the failure modes

Pick a failure in the **LLM** selector at the top of the UI (or send the header
`x-llm-fault: timeout | error | invalid | refusal | slow | chaos`) and ask the coach again. The answer
still arrives, with a banner naming the failure. `LLM_FAULT` does the same for every call.
For a snappy demo of `timeout`, start with `LLM_TIMEOUT_MS=3000`.

Click the status pill at the top right to open the **Agent monitor**: every LLM call as it
happens, its failed attempts, who answered, and the circuit breaker opening and closing. Pick
`chaos (40% fail)` and press **Send 6 test calls** to watch retries and fallbacks live.

## Run it locally

### Requirements

| Tool    | Version                                       | Why                                                                      |
| ------- | --------------------------------------------- | ------------------------------------------------------------------------ |
| Node.js | **22.12 or newer** (LTS; tested on 22 and 24) | runs the service; pinned in `.nvmrc` and `engines`, enforced by `.npmrc` |
| npm     | 10 or newer (ships with Node.js)              | installs dependencies                                                    |
| Docker  | optional                                      | alternative way to run it                                                |

Check with `node --version`. With nvm: `nvm install && nvm use` picks the right version.

The Claude Code hooks in `.claude/hooks/` are dependency-free and need only Node.js 18+. If
Node.js is missing or too old, they skip with a message instead of failing, so the agent
configuration works on any machine.

```bash
git clone https://github.com/AnonBTC-dot/skill-compass.git
cd skill-compass
npm ci
cp .env.example .env     # optional: add ANTHROPIC_API_KEY for the agent feature
npm run dev
```

Open http://127.0.0.1:3000 for the web UI and http://127.0.0.1:3000/docs for the interactive
API docs. For a production build: `npm run build && npm start`.

With Docker:

```bash
docker build -t skill-compass .
docker run --rm -p 3000:3000 --env-file .env skill-compass
```

## The LLM: what it does and how to set it up

The service runs fully without an API key. A key only lets Claude answer the agent features;
without one, or when Claude fails, a deterministic planner answers and the UI says so.

**What each LLM call is for**

| Feature                 | Endpoint                                     | What Claude does                                                                                                                                                   | Without Claude                                                                |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Goal from a job posting | `POST /api/agent/goal-from-text`             | Reads free text and picks goal skills and levels, only from the skill graph                                                                                        | Keyword and alias matching against the skill graph                            |
| Coach                   | `POST /api/learners/:id/coach`               | Explains every open step for this learner: why, what to reuse, a practice task                                                                                     | Advice built from the plan: prerequisites, transfer, levels                   |
| What to study           | `POST /api/learners/:id/steps/:stepId/study` | Adds an intro, a tip per topic and a tailored project to the curated topics                                                                                        | The curated topics, docs link and a project sized to the level                |
| Order debate            | `POST /api/learners/:id/debate`              | Argues for or against moving a step; prerequisite rules overrule it in code                                                                                        | The prerequisite check answers                                                |
| Coach chat              | `POST /api/learners/:id/chat`                | Answers and proposes tool calls (finish, skip, start or move a step, daily time, open a study plan); code checks each one and only touches steps the message names | A keyword parser (English and Spanish) proposes the same tool calls           |
| Step quiz               | `POST /api/learners/:id/steps/:stepId/quiz`  | Writes three scenario questions on the step's topics; answers stay on the server and a pass marks the step done                                                    | A topic-recognition quiz from the curated guides that never marks a step done |

**Variables** (copy `.env.example` to `.env`; all optional)

| Variable             | Default               | Purpose                                                                                     |
| -------------------- | --------------------- | ------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`  | unset                 | Turns on Claude. Unset means every agent call uses the built-in planner.                    |
| `LLM_MODEL`          | `claude-opus-5-5`     | Model id                                                                                    |
| `LLM_EFFORT`         | `low`                 | `low`, `medium` or `high`                                                                   |
| `LLM_TIMEOUT_MS`     | `20000`               | One time budget for all attempts of a call                                                  |
| `LLM_FAULT`          | `none`                | Simulate a failure on every call: `timeout`, `error`, `invalid`, `refusal`, `slow`, `chaos` |
| `ALLOW_FAULT_HEADER` | on outside production | Allows the `x-llm-fault` header and the UI's LLM failure selector                           |

**When the key is missing or failing**, nothing crashes and no agent call returns a 500 for it.
Every agent response carries `meta.source` (`llm` or `fallback`) and, for a fallback, a reason
and a fixed message, for example `auth: The LLM credentials were rejected.` or
`not_configured: No LLM is configured, so the built-in planner answered.` The header pill says
"No API key: built-in planner" when no key is set. After repeated service failures a circuit
breaker pauses calls for a moment (`circuit_open`) instead of making every request wait.

## Develop

| Task              | Command                      |
| ----------------- | ---------------------------- |
| All quality gates | `npm run check`              |
| Tests (watch)     | `npm run test:watch`         |
| Coverage          | `npm run test:coverage`      |
| Build             | `npm run build && npm start` |

Git hooks (lefthook) run format, lint and typecheck before each commit and check commit
messages. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the design.

## How this was built with agents

- Agent rules: [`AGENTS.md`](AGENTS.md), imported by [`CLAUDE.md`](CLAUDE.md).
- Claude Code config: [`.claude/`](.claude) (hooks, subagents, commands, skills).
- Decisions: [`.worklog/README.md`](.worklog/README.md), linked to commits with `Decision: Dn` trailers.
- Session logs: [`agent-logs/`](agent-logs), redacted with `scripts/export-session-logs.ts`.

### Credits

Agent setup adapted from public, widely used work:

- [obra/superpowers](https://github.com/obra/superpowers): brainstorm, plan, TDD and verification workflow skills, installed as a plugin.
- [anthropics/skills](https://github.com/anthropics/skills): reference for skill structure.
- [shanraisshan/claude-code-best-practice](https://github.com/shanraisshan/claude-code-best-practice) and the [Claude Code docs](https://code.claude.com/docs): CLAUDE.md, hooks and subagent patterns.

The skill graph and work log template come from the Proxify starter kit (`docs/CHALLENGE.md`).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Pull requests run CI, CodeQL, dependency review and an
automated Claude code review. Please report vulnerabilities privately as described in
[SECURITY.md](SECURITY.md), and follow the [Code of Conduct](CODE_OF_CONDUCT.md). Changes are
listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © 2026 AnonBTC-dot
