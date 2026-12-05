import { describe, expect, it } from 'vitest';

import { buildTestApp } from './helpers.js';

const profile = {
  name: 'Lea',
  experienceYears: 5,
  skills: [{ skill: 'Python', level: 4 }],
  goal: { kind: 'stack', skills: ['Next.js', 'PostgreSQL'] },
};

async function setup() {
  const { app } = await buildTestApp();
  const learner = (
    await app.inject({ method: 'POST', url: '/api/learners', payload: profile })
  ).json<{ id: string }>();
  return { app, id: learner.id };
}

describe('exports', () => {
  it('downloads the path as Markdown', async () => {
    const { app, id } = await setup();
    const res = await app.inject({ method: 'GET', url: `/api/learners/${id}/export.md` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/markdown');
    expect(res.headers['content-disposition']).toContain('learning-path.md');
    expect(res.body).toContain('# Learning path: Lea → Next.js, PostgreSQL');
    expect(res.body).toContain('## 1. [ ] JavaScript');
  });

  it('downloads open steps as a calendar from a chosen day and time', async () => {
    const { app, id } = await setup();
    const res = await app.inject({
      method: 'GET',
      url: `/api/learners/${id}/export.ics?start=2027-01-04&time=07:30`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.body).toContain('DTSTART:20270104T073000');
    expect(res.body).toContain('SUMMARY:Study JavaScript');
  });

  it('rejects a malformed time and an unknown learner', async () => {
    const { app, id } = await setup();
    const bad = await app.inject({
      method: 'GET',
      url: `/api/learners/${id}/export.ics?time=25:00`,
    });
    expect(bad.statusCode).toBe(400);
    const impossible = await app.inject({
      method: 'GET',
      url: `/api/learners/${id}/export.ics?start=2027-02-30`,
    });
    expect(impossible.statusCode).toBe(400);
    const missing = await app.inject({ method: 'GET', url: '/api/learners/nobody/export.md' });
    expect(missing.statusCode).toBe(404);
  });
});
