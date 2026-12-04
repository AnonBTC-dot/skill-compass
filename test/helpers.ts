import type { FastifyInstance } from 'fastify';

import { InMemoryLearnerRepository } from '../src/application/in-memory-learner-repository.js';
import { LearnerService } from '../src/application/learner-service.js';
import { buildApp } from '../src/http/app.js';
import { loadCatalog } from '../src/infra/catalog-loader.js';

/** Builds the real app on the real data files, with an in-memory repository. */
export async function buildTestApp(): Promise<{ app: FastifyInstance; service: LearnerService }> {
  const catalog = await loadCatalog('data');
  let n = 0;
  const service = new LearnerService({
    repository: new InMemoryLearnerRepository(),
    catalog,
    newId: () => `learner-${String(++n)}`,
    now: () => new Date('2026-12-05T08:00:00Z'),
  });
  return { app: await buildApp({ service }), service };
}
