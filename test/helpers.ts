import type { FastifyInstance } from 'fastify';

import { AgentService } from '../src/application/agent/agent-service.js';
import type { LlmClient } from '../src/application/agent/llm.js';
import { ResilientLlm } from '../src/application/agent/resilient-llm.js';
import { InMemoryLearnerRepository } from '../src/application/in-memory-learner-repository.js';
import { LearnerService } from '../src/application/learner-service.js';
import { buildApp } from '../src/http/app.js';
import { loadCatalog } from '../src/infra/catalog-loader.js';
import { FaultInjectingLlmClient } from '../src/infra/llm/fault-injecting-llm-client.js';
import { UnconfiguredLlmClient } from '../src/infra/llm/unconfigured-llm-client.js';

export interface TestApp {
  readonly app: FastifyInstance;
  readonly service: LearnerService;
  readonly llm: ResilientLlm;
}

/** Builds the real app on the real data files, with an in-memory repository and a fake LLM. */
export async function buildTestApp(
  client: LlmClient = new UnconfiguredLlmClient(),
  allowFaultHeader = true,
): Promise<TestApp> {
  const catalog = await loadCatalog('data');
  let n = 0;
  const service = new LearnerService({
    repository: new InMemoryLearnerRepository(),
    catalog,
    newId: () => `learner-${String(++n)}`,
    now: () => new Date('2026-12-05T08:00:00Z'),
  });
  const llm = new ResilientLlm(new FaultInjectingLlmClient(client), {
    timeoutMs: 300,
    baseBackoffMs: 1,
  });
  const agent = new AgentService({ llm, learners: service });
  return {
    app: await buildApp({ service, agent, llm, model: client.model, allowFaultHeader }),
    service,
    llm,
  };
}
