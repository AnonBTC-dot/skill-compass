import { describe, expect, it } from 'vitest';

import { ScriptedLlm } from './fixtures/scripted-llm.js';
import { buildTestApp } from './helpers.js';

interface Learner {
  id: string;
  path: { steps: { id: string; skillName: string; topicsDone?: string[] }[] };
}

interface Study {
  value: {
    plan: {
      docsUrl?: string;
      topics: { title: string; level: number; done: boolean; tip?: string }[];
      project: string;
    };
    intro: string;
  };
  meta: { source: string; reason?: string };
}

const profile = {
  name: 'Lea',
  experienceYears: 3,
  skills: [{ skill: 'JavaScript', level: 3 }],
  goal: { kind: 'stack', skills: ['Docker'] },
};

async function setup(...script: ConstructorParameters<typeof ScriptedLlm>) {
  const { app } = await buildTestApp(new ScriptedLlm(...script));
  const learner = (
    await app.inject({ method: 'POST', url: '/api/learners', payload: profile })
  ).json<Learner>();
  const docker = learner.path.steps.find((s) => s.skillName === 'Docker')?.id ?? '';
  const study = async (headers: Record<string, string> = {}) =>
    (
      await app.inject({
        method: 'POST',
        url: `/api/learners/${learner.id}/steps/${docker}/study`,
        headers,
      })
    ).json<Study>();
  return { app, learner, docker, study };
}

describe('agent: what to study for a step', () => {
  it('gives the topics for the level range and the docs link, without the LLM', async () => {
    const { study } = await setup();
    const body = await study();
    expect(body.meta).toMatchObject({ source: 'fallback' });
    expect(body.value.plan.docsUrl).toBe('https://docs.docker.com/get-started/');
    expect(body.value.plan.topics.map((t) => t.title)).toEqual([
      'Containers vs virtual machines',
      'Running images and containers',
      'Writing a Dockerfile',
      'Image layers and caching',
      'Volumes and bind mounts',
    ]);
    expect(body.value.intro).not.toBe('');
  });

  it('adds personal tips from the LLM, only for topics in the plan', async () => {
    const { study } = await setup({
      value: {
        intro: 'You know JavaScript, so think of images like npm packages.',
        topics: [{ topic: 'Writing a Dockerfile', tip: 'Containerise a Node app.' }],
        project: 'Dockerise your last Node.js API with compose.',
      },
    });
    const body = await study();
    expect(body.meta.source).toBe('llm');
    expect(body.value.intro).toMatch(/npm packages/);
    expect(body.value.plan.project).toMatch(/compose/);
    const tip = body.value.plan.topics.find((t) => t.title === 'Writing a Dockerfile')?.tip;
    expect(tip).toBe('Containerise a Node app.');
  });

  it('still answers with the plan when the LLM fails', async () => {
    const { study } = await setup({ value: { intro: 'x', topics: [], project: 'y' } });
    const body = await study({ 'x-llm-fault': 'timeout' });
    expect(body.meta).toMatchObject({ source: 'fallback', reason: 'timeout' });
    expect(body.value.plan.topics.length).toBe(5);
  });

  it('ticks study topics and keeps them on the learner', async () => {
    const { app, learner, docker, study } = await setup();
    const res = await app.inject({
      method: 'PUT',
      url: `/api/learners/${learner.id}/steps/${docker}/topics`,
      payload: { topic: 'Writing a Dockerfile', done: true },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<Learner>().path.steps.find((s) => s.id === docker)?.topicsDone).toEqual([
      'Writing a Dockerfile',
    ]);
    const body = await study();
    expect(body.value.plan.topics.filter((t) => t.done).map((t) => t.title)).toEqual([
      'Writing a Dockerfile',
    ]);
  });

  it('rejects a topic that is not part of the step', async () => {
    const { app, learner, docker } = await setup();
    const res = await app.inject({
      method: 'PUT',
      url: `/api/learners/${learner.id}/steps/${docker}/topics`,
      payload: { topic: 'Kubernetes operators', done: true },
    });
    expect(res.statusCode).toBe(400);
  });

  it('answers 404 for an unknown step', async () => {
    const { app, learner } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: `/api/learners/${learner.id}/steps/skill-999/study`,
    });
    expect(res.statusCode).toBe(404);
  });

  it('falls back when the LLM names a topic outside the plan', async () => {
    const { study } = await setup(
      { value: { intro: 'Hi', topics: [{ topic: 'Kubernetes', tip: 'x' }], project: 'p' } },
      { value: { intro: 'Hi', topics: [{ topic: 'Kubernetes', tip: 'x' }], project: 'p' } },
    );
    const body = await study();
    expect(body.meta).toMatchObject({ source: 'fallback', reason: 'invalid_output' });
    expect(body.value.plan.topics.every((t) => t.tip === undefined)).toBe(true);
  });

  it('answers 404 when ticking a topic of an unknown step', async () => {
    const { app, learner } = await setup();
    const res = await app.inject({
      method: 'PUT',
      url: `/api/learners/${learner.id}/steps/skill-999/topics`,
      payload: { topic: 'Anything', done: true },
    });
    expect(res.statusCode).toBe(404);
  });
});
