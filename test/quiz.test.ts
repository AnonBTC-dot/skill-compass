import { describe, expect, it } from 'vitest';

import { ScriptedLlm } from './fixtures/scripted-llm.js';
import { buildTestApp } from './helpers.js';

interface Learner {
  id: string;
  path: { steps: { id: string; skillName: string; status: string }[] };
}
interface Sheet {
  value: { quizId: string; questions: { question: string; options: string[] }[] };
  meta: { source: string; reason?: string };
}
interface Result {
  score: number;
  passed: boolean;
  source: string;
  verified: boolean;
  review: string[];
  results: { correct: boolean; answer: number }[];
  learner: Learner;
}

const profile = {
  name: 'Lea',
  experienceYears: 5,
  skills: [{ skill: 'Python', level: 4 }],
  goal: { kind: 'stack', skills: ['Next.js', 'PostgreSQL'] },
};

async function setup(llm = new ScriptedLlm()) {
  const { app, service } = await buildTestApp(llm);
  const learner = (
    await app.inject({ method: 'POST', url: '/api/learners', payload: profile })
  ).json<Learner>();
  const id = (name: string) => learner.path.steps.find((s) => s.skillName === name)?.id ?? '';
  const start = async (stepId: string, headers: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url: `/api/learners/${learner.id}/steps/${stepId}/quiz`,
      headers,
    });
  const answer = async (quizId: string, answers: number[]) =>
    app.inject({
      method: 'POST',
      url: `/api/learners/${learner.id}/quizzes/${quizId}`,
      payload: { answers },
    });
  const firstTopic = async (stepId: string) =>
    (await service.studyPlan(learner.id, stepId)).topics[0]?.title ?? '';
  return { app, llm, learner, id, start, answer, firstTopic };
}

describe('step quiz', () => {
  it('serves LLM questions without the answers and marks the step done on a pass', async () => {
    const { llm, id, start, answer, firstTopic } = await setup();
    const topic = await firstTopic(id('JavaScript'));
    const q = (n: number) => ({
      topic,
      question: `Question ${String(n)}?`,
      options: ['right', `wrong a${String(n)}`, `wrong b${String(n)}`, `wrong c${String(n)}`],
      answer: 0,
      explain: 'Because.',
    });
    llm.enqueue({ value: { questions: [q(1), q(2), q(3)] } });

    const sheet = (await start(id('JavaScript'))).json<Sheet>();
    expect(sheet.meta.source).toBe('llm');
    expect(sheet.value.questions).toHaveLength(3);
    expect(JSON.stringify(sheet.value)).not.toContain('"answer"');
    expect(JSON.stringify(sheet.value)).not.toContain('"topic"');
    const picks = sheet.value.questions.map((x) => x.options.indexOf('right'));

    const res = await answer(sheet.value.quizId, picks);
    const result = res.json<Result>();
    expect(result).toMatchObject({ score: 3, passed: true, verified: true, review: [] });
    expect(result.learner.path.steps.find((s) => s.id === id('JavaScript'))?.status).toBe('done');
  });

  it('lists topics to review and keeps the step open on a fail', async () => {
    const { id, start, answer } = await setup();
    const sheet = (await start(id('JavaScript'))).json<Sheet>();
    expect(sheet.meta).toMatchObject({ source: 'fallback' });
    const res = await answer(sheet.value.quizId, [9, 9, 9]);
    const result = res.json<Result>();
    expect(result).toMatchObject({ score: 0, passed: false, verified: false });
    expect(result.review).toHaveLength(sheet.value.questions.length);
    expect(result.learner.path.steps.find((s) => s.id === id('JavaScript'))?.status).toBe('todo');
  });

  it('builds a quiz from the curated topics when the LLM returns garbage', async () => {
    const { id, start } = await setup();
    const sheet = (await start(id('JavaScript'), { 'x-llm-fault': 'invalid' })).json<Sheet>();
    expect(sheet.meta).toMatchObject({ source: 'fallback', reason: 'invalid_output' });
    expect(sheet.value.questions[0]?.question).toContain('JavaScript');
    expect(sheet.value.questions[0]?.options).toHaveLength(4);
  });

  it('rejects an LLM quiz with the wrong number of options and falls back', async () => {
    const llm = new ScriptedLlm();
    const { id, start, firstTopic } = await setup(llm);
    const topic = await firstTopic(id('JavaScript'));
    const bad = { topic, question: 'q', options: ['a', 'b'], answer: 0, explain: 'e' };
    llm.enqueue(
      { value: { questions: [bad, bad, bad] } },
      { value: { questions: [bad, bad, bad] } },
    );
    const sheet = (await start(id('JavaScript'))).json<Sheet>();
    expect(sheet.meta.source).toBe('fallback');
  });

  it('does not verify a step with the built-in quiz, even on a pass', async () => {
    const { id, start, answer, firstTopic } = await setup();
    const sheet = (await start(id('JavaScript'))).json<Sheet>();
    const topic = await firstTopic(id('JavaScript'));
    const picks = sheet.value.questions.map((q) => Math.max(0, q.options.indexOf(topic)));
    const result = (await answer(sheet.value.quizId, picks)).json<Result>();
    expect(result).toMatchObject({ source: 'fallback', verified: false });
    expect(result.learner.path.steps.find((s) => s.id === id('JavaScript'))?.status).toBe('todo');
  });

  it("refuses to grade another learner's quiz", async () => {
    const { app, id, start } = await setup();
    const sheet = (await start(id('JavaScript'))).json<Sheet>();
    const other = (
      await app.inject({ method: 'POST', url: '/api/learners', payload: profile })
    ).json<Learner>();
    const res = await app.inject({
      method: 'POST',
      url: `/api/learners/${other.id}/quizzes/${sheet.value.quizId}`,
      payload: { answers: [0, 0, 0] },
    });
    expect(res.statusCode).toBe(404);
  });

  it('grades a quiz only once', async () => {
    const { id, start, answer } = await setup();
    const sheet = (await start(id('JavaScript'))).json<Sheet>();
    await answer(sheet.value.quizId, [0, 0, 0]);
    expect((await answer(sheet.value.quizId, [0, 0, 0])).statusCode).toBe(404);
  });

  it('answers 404 for an unknown step', async () => {
    const { start } = await setup();
    expect((await start('nope')).statusCode).toBe(404);
  });
});
