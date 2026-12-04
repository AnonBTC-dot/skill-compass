import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';

import { buildTestApp } from './helpers.js';

describe('HTTP API: catalog and ops', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    ({ app } = await buildTestApp());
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
    expect(res.json()).toEqual([{ id: 26, name: 'TypeScript', parentId: 7 }]);
  });

  it('rejects an empty query with 400', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/skills?q=' });
    expect(res.statusCode).toBe(400);
  });

  it('lists roles with resolved skill names', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/roles' });
    const roles = res.json<{ id: string; skills: { name: string }[] }[]>();
    expect(roles.find((r) => r.id === 'backend-node')?.skills.map((s) => s.name)).toContain(
      'Node.js',
    );
  });

  it('serves the web UI and its script at the root', async () => {
    const page = await app.inject({ method: 'GET', url: '/' });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect(page.body).toContain('skill-compass');
    const script = await app.inject({ method: 'GET', url: '/app.js' });
    expect(script.statusCode).toBe(200);
  });

  it('serves the OpenAPI document', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.json()).toHaveProperty(['paths', '/api/learners']);
  });
});
