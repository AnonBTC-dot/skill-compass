import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';

import { buildApp } from '../src/http/app.js';
import { loadSkillGraph } from '../src/infra/skill-graph-loader.js';

describe('HTTP API', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ graph: await loadSkillGraph('data/skills.json') });
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports health with the size of the real skill graph', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', skills: 100 });
  });

  it('filters skills by name', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/skills?q=typescript' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([{ id: 26, name: 'TypeScript', parentId: 7 }]);
  });

  it('rejects an empty query with 400', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/skills?q=' });
    expect(res.statusCode).toBe(400);
  });

  it('serves the OpenAPI document', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('paths./api/skills');
  });
});
