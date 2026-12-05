# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- UI type and texture: Fraunces and Public Sans, hero figures as a trail sign, contour lines and
  grain on the map band, trail-blaze step markers.

### Added

- Skill graph domain model loaded and validated from the starter-kit `skills.json`.
- Fastify API with zod validation, OpenAPI docs at `/docs`, `/health` and `/api/skills`.
- Agent configuration: `AGENTS.md`, `CLAUDE.md`, hooks, subagents, commands and skills.
- CI on Node 22 and 24, gitleaks secret scan, CodeQL, dependency review, Claude code review.
- Community files: contributing guide, security policy, code of conduct, issue and PR templates.
- Skill profile, gap analysis with prerequisites and skill transfer, learning path with hour
  estimates, progress check with replanning (D8).
- SQLite persistence and the learner REST API (D9).
- Claude agent: goal from a job posting, step coach and order debate, each with a
  deterministic fallback, time budget, retries, circuit breaker and fault injection (D10).
- Web UI at `/` that shows all five capabilities and the LLM failure switch (D11).
- What to study for each step: curated topics and docs for all 100 skills, tips and a project
  from the agent, and topics you can tick off (D12).
- Redesigned web UI: route map hero, step timeline, light and dark themes, motion (D13).
- README section on what each LLM call does, its variables and what happens without a key.
- Agent monitor: live list of LLM calls with retries, fallbacks and circuit breaker state at
  `GET /api/agent/calls`, plus a `chaos` fault mode that fails 40% of attempts (D14).
- Coach chat with guarded tools: report progress or ask for changes in plain words; every tool
  call is checked against the plan's rules before it runs (D14).
- Step quiz: the agent writes three questions on a step's topics, the server keeps the answers,
  and passing marks the step done (D14).
- Exports: the path as a Markdown checklist, and open steps as daily study blocks in an
  iCalendar file for any calendar app (D14).
- "When you'll finish" chart: hours left by date with a milestone per step, and a what-if
  slider for daily minutes that can be saved; confetti when a step is done (D13).
