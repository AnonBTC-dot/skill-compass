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

- [Core capabilities](#core-capabilities)
- [Run it locally](#run-it-locally)
- [Develop](#develop)
- [How this was built with agents](#how-this-was-built-with-agents)
- [Contributing](#contributing)
- [License](#license)

## Core capabilities

| Capability                                                   | Status  |
| ------------------------------------------------------------ | ------- |
| Skill profile: skills, levels, experience and goal           | planned |
| Gap analysis from the skill graph (`data/skills.json`)       | planned |
| Learning path with time estimates                            | planned |
| Progress check: done, next, replanning when the path changes | planned |
| Agent feature: LLM coach with deterministic fallback         | planned |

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

Open http://127.0.0.1:3000/docs for the interactive API docs.

With Docker:

```bash
docker build -t skill-compass .
docker run --rm -p 3000:3000 --env-file .env skill-compass
```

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
