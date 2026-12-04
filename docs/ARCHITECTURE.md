# Architecture

Ports and adapters. Dependencies point inward: `http` and `infra` depend on `application`
and `domain`; `domain` depends on nothing.

```
src/
  domain/        pure logic, no I/O: skill graph, gap analysis, path planning, progress
  application/   use cases that orchestrate domain logic through ports (repositories, LLM)
  infra/         adapters: skill-graph loader, SQLite repositories, Anthropic LLM client
  http/          Fastify app, routes with zod schemas (validation + OpenAPI from one source)
  config.ts      environment parsed once with zod, fail fast
  main.ts        composition root: load config, wire adapters, start server
```

## Rules

- `domain/` never imports from `infra/`, `http/`, Node I/O modules or third-party SDKs.
- Every external input (HTTP, env, JSON files, LLM output) is parsed with zod at the boundary.
- The LLM sits behind an `LlmClient` port. The service must stay fully usable when it fails:
  every agent feature has a deterministic fallback and reports which one answered.
- `buildApp()` takes its dependencies as arguments, so tests drive it with `app.inject()` and fakes.
