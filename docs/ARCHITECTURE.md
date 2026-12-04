# Architecture

Ports and adapters. Dependencies point inward: `http` and `infra` depend on `application`
and `domain`; `domain` depends on nothing.

```
src/
  domain/        pure logic, no I/O: skill graph, gap analysis, path planning, progress
  application/   use cases that orchestrate domain logic through ports (repositories, LLM)
  infra/         adapters: skill-graph loader, SQLite repositories, Anthropic LLM client
  http/          Fastify app, routes with zod schemas (validation + OpenAPI from one source)
  composition.ts wires adapters into services from config (reused by tests)
  config.ts      environment parsed once with zod, fail fast
  main.ts        entry point: load config and catalog, open SQLite, start server
public/          static web UI (plain HTML/CSS/JS, no build step) served at /
```

## The agent layer

```
AgentService ──▶ ResilientLlm ──▶ FaultInjectingLlmClient ──▶ AnthropicLlmClient
     │              │  one time budget for all attempts         (or UnconfiguredLlmClient
     │              │  jittered retries for transient failures    when no key is set)
     │              │  circuit breaker on service failures only
     ▼              ▼
 domain/coaching.ts  deterministic twin for every feature
```

- `goalFromText`, `coach` and `debate` each pass a fallback and an `accept` check to
  `ResilientLlm.run`. The result carries `meta`: `source` (`llm` or `fallback`), a reason from
  a fixed list, attempts and latency. Raw SDK errors never reach clients.
- Structured outputs are validated with zod; `z.enum` built from the skill graph or the step
  ids means the model can only name things that exist.
- In the order debate, prerequisite rules overrule the model, and the reorder is checked
  again against fresh data before it is saved.
- User text is placed inside tags with `<` and `>` escaped, so it cannot close them.

## Rules

- `domain/` never imports from `infra/`, `http/`, Node I/O modules or third-party SDKs.
- Every external input (HTTP, env, JSON files, LLM output) is parsed with zod at the boundary.
- The LLM sits behind an `LlmClient` port. The service must stay fully usable when it fails:
  every agent feature has a deterministic fallback and reports which one answered.
- `buildApp()` takes its dependencies as arguments, so tests drive it with `app.inject()` and fakes.
