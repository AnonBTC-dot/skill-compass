import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';

import { buildTestApp } from './helpers.js';

interface Step {
  id: string;
  skillName: string;
  status: string;
  estimatedHours: number;
  transferFrom?: string;
}
interface Learner {
  id: string;
  path: { totalHours: number; steps: Step[] };
  progress: { completedSteps: number; percent: number; next: Step | null; etaDays: number };
}

const pythonDev = {
  name: 'Lea',
  experienceYears: 5,
  minutesPerDay: 30,
  skills: [
    { skill: 'Python', level: 4 },
    { skill: 'FastAPI', level: 4 },
    { skill: 'PostgreSQL', level: 3 },
    { skill: 'Docker', level: 3 },
  ],
  goal: { kind: 'role', roleId: 'backend-node' },
};

describe('HTTP API: the four deterministic capabilities', () => {
  let app: FastifyInstance;
  let learner: Learner;

  beforeAll(async () => {
    ({ app } = await buildTestApp());
    const res = await app.inject({ method: 'POST', url: '/api/learners', payload: pythonDev });
    expect(res.statusCode).toBe(201);
    learner = res.json<Learner>();
  });

  afterAll(async () => {
    await app.close();
  });

  it('stores the skill profile and returns it with skill names', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/learners/${learner.id}` });
    const body = res.json<{ skills: unknown[] }>();
    expect(body).toMatchObject({
      name: 'Lea',
      experienceYears: 5,
      goal: { kind: 'role', roleId: 'backend-node', title: 'Backend developer (Node.js)' },
    });
    expect(body.skills).toContainEqual({ id: 75, name: 'Python', level: 4 });
  });

  it('lists the gaps for the goal and credits transferable skills', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/learners/${learner.id}/gaps` });
    const { gaps, alreadyCovered } = res.json<{
      gaps: { skill: { name: string }; transfer?: { from: { name: string } } }[];
      alreadyCovered: { skill: { name: string } }[];
    }>();
    const names = gaps.map((g) => g.skill.name);
    expect(names).toEqual(expect.arrayContaining(['JavaScript', 'Node.js', 'Express.js']));
    expect(gaps.find((g) => g.skill.name === 'Express.js')?.transfer?.from.name).toBe('FastAPI');
    expect(alreadyCovered.map((c) => c.skill.name)).toEqual(
      expect.arrayContaining(['PostgreSQL', 'Docker']),
    );
  });

  it('orders the learning path with prerequisites first and estimates time', () => {
    const order = learner.path.steps.map((s) => s.skillName);
    expect(order.indexOf('JavaScript')).toBeLessThan(order.indexOf('Node.js'));
    expect(order.indexOf('Node.js')).toBeLessThan(order.indexOf('Express.js'));
    expect(learner.path.totalHours).toBeGreaterThan(0);
    expect(learner.progress).toMatchObject({ completedSteps: 0, percent: 0 });
    expect(learner.progress.next?.skillName).toBe('JavaScript');
  });

  it('marks a step done and tells what comes next', async () => {
    const first = learner.path.steps[0];
    const res = await app.inject({
      method: 'PUT',
      url: `/api/learners/${learner.id}/steps/${first?.id ?? ''}`,
      payload: { status: 'done' },
    });
    const updated = res.json<Learner>();
    expect(updated.progress.completedSteps).toBe(1);
    expect(updated.progress.next?.skillName).not.toBe(first?.skillName);
  });

  it('replans when the goal changes and keeps finished work', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/learners/${learner.id}`,
      payload: { goal: { kind: 'stack', skills: ['TypeScript', 'Next.js'] } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<Learner & { change: { added: string[]; removed: string[] } }>();
    expect(body.path.steps.find((s) => s.skillName === 'JavaScript')?.status).toBe('done');
    expect(body.change.added).toContain('Next.js');
    expect(body.change.removed).toContain('Express.js');
  });

  it('lets the user add and remove gaps by hand', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/learners/${learner.id}`,
      payload: { overrides: { added: ['GraphQL'], removed: ['Next.js'] } },
    });
    const names = res.json<Learner>().path.steps.map((s) => s.skillName);
    expect(names).toContain('GraphQL');
    expect(names).not.toContain('Next.js');
  });

  it('returns progress on its own', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/learners/${learner.id}/progress` });
    expect(res.json()).toMatchObject({ completedSteps: 1 });
  });

  it.each([
    ['unknown learner', 'GET', '/api/learners/nope', undefined, 404],
    ['unknown step', 'PUT', '/api/learners/learner-1/steps/x', { status: 'done' }, 404],
    ['bad status', 'PUT', '/api/learners/learner-1/steps/x', { status: 'finished' }, 400],
    ['patch of unknown learner', 'PATCH', '/api/learners/nope', { name: 'X' }, 404],
    [
      'unknown skill in overrides',
      'PATCH',
      '/api/learners/learner-1',
      { overrides: { added: ['Cobol'], removed: [] } },
      400,
    ],
    [
      'unknown skill in goal',
      'PATCH',
      '/api/learners/learner-1',
      { goal: { kind: 'stack', skills: ['Cobol'] } },
      400,
    ],
  ] as const)('answers %s with %i', async (_, method, url, payload, code) => {
    const res = await app.inject({ method, url, ...(payload && { payload }) });
    expect(res.statusCode).toBe(code);
  });

  it('answers malformed JSON with 400, not 500', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/learners',
      headers: { 'content-type': 'application/json' },
      payload: '{bad',
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects unknown skills and roles with a clear message', async () => {
    const badSkill = await app.inject({
      method: 'POST',
      url: '/api/learners',
      payload: { ...pythonDev, skills: [{ skill: 'Cobol', level: 3 }] },
    });
    expect(badSkill.statusCode).toBe(400);
    expect(badSkill.json<{ message: string }>().message).toMatch(/Unknown skill "Cobol"/);

    const badRole = await app.inject({
      method: 'POST',
      url: '/api/learners',
      payload: { ...pythonDev, goal: { kind: 'role', roleId: 'astronaut' } },
    });
    expect(badRole.statusCode).toBe(400);
  });
});
