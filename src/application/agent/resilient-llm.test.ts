import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ScriptedLlm } from '../../../test/fixtures/scripted-llm.js';
import { LlmError } from './llm.js';
import { ResilientLlm } from './resilient-llm.js';

const request = { task: 't', system: 's', prompt: 'p', schema: z.object({ n: z.number() }) };
const fallback = () => ({ n: -1 });
const fast = { timeoutMs: 200, baseBackoffMs: 1 };

describe('ResilientLlm', () => {
  it('returns the LLM answer and says so', async () => {
    const llm = new ResilientLlm(new ScriptedLlm({ value: { n: 1 } }), fast);
    expect(await llm.run(request, fallback)).toMatchObject({
      value: { n: 1 },
      meta: { source: 'llm', model: 'scripted-model', attempts: 1 },
    });
  });

  it('retries a transient failure and then succeeds', async () => {
    const client = new ScriptedLlm(
      { error: new LlmError('unavailable', '529') },
      { value: { n: 2 } },
    );
    const outcome = await new ResilientLlm(client, fast).run(request, fallback);
    expect(outcome).toMatchObject({ value: { n: 2 }, meta: { source: 'llm', attempts: 2 } });
  });

  it('falls back when the time budget runs out', async () => {
    const outcome = await new ResilientLlm(new ScriptedLlm('hang'), fast).run(request, fallback);
    expect(outcome).toMatchObject({
      value: { n: -1 },
      meta: { source: 'fallback', reason: 'timeout' },
    });
  });

  it('falls back on invalid output after retrying once', async () => {
    const client = new ScriptedLlm({ value: { n: 'x' } }, { value: { wrong: true } });
    const outcome = await new ResilientLlm(client, fast).run(request, fallback);
    expect(outcome.meta).toMatchObject({
      source: 'fallback',
      reason: 'invalid_output',
      attempts: 2,
    });
  });

  it('treats an answer rejected by accept() as invalid output', async () => {
    const client = new ScriptedLlm({ value: { n: 0 } }, { value: { n: 0 } });
    const outcome = await new ResilientLlm(client, fast).run(request, fallback, {
      accept: (v) => (v.n === 0 ? 'zero is not allowed' : undefined),
    });
    expect(outcome.meta).toMatchObject({
      source: 'fallback',
      reason: 'invalid_output',
      attempts: 2,
    });
  });

  it('does not retry refusals or missing configuration', async () => {
    for (const kind of ['refused', 'auth', 'not_configured'] as const) {
      const client = new ScriptedLlm({ error: new LlmError(kind, kind) });
      const outcome = await new ResilientLlm(client, fast).run(request, fallback);
      expect(outcome.meta).toMatchObject({ source: 'fallback', reason: kind, attempts: 1 });
    }
  });

  it('opens the circuit after repeated failures and closes it after the cooldown', async () => {
    let now = 0;
    const failing = { error: new LlmError('auth', 'bad key') };
    const client = new ScriptedLlm(failing, failing, failing, { value: { n: 3 } });
    const llm = new ResilientLlm(
      client,
      { ...fast, failureThreshold: 3, cooldownMs: 1000 },
      {
        now: () => now,
      },
    );
    for (let i = 0; i < 3; i++) await llm.run(request, fallback);
    expect(llm.circuitOpen).toBe(true);
    const skipped = await llm.run(request, fallback);
    expect(skipped.meta).toMatchObject({ source: 'fallback', reason: 'circuit_open', attempts: 0 });
    expect(client.requests).toHaveLength(3);

    now = 1001;
    expect(llm.circuitOpen).toBe(false);
    expect((await llm.run(request, fallback)).meta.source).toBe('llm');
  });

  it('does not count a missing API key towards the circuit breaker', async () => {
    const missing = { error: new LlmError('not_configured', 'no key') };
    const llm = new ResilientLlm(new ScriptedLlm(missing, missing, missing), {
      ...fast,
      failureThreshold: 2,
    });
    for (let i = 0; i < 3; i++) await llm.run(request, fallback);
    expect(llm.circuitOpen).toBe(false);
  });
});

describe('ResilientLlm hardening', () => {
  it('keeps the circuit closed when failures are about the request, not the service', async () => {
    const refused = { error: new LlmError('refused', 'no') };
    const bad = { error: new LlmError('bad_request', '400') };
    const llm = new ResilientLlm(new ScriptedLlm(refused, bad, refused, bad), {
      ...fast,
      failureThreshold: 2,
    });
    for (let i = 0; i < 4; i++) await llm.run(request, fallback);
    expect(llm.circuitOpen).toBe(false);
  });

  it('enforces the time budget even when a client ignores the abort signal', async () => {
    const stubborn = {
      model: 'stubborn',
      generate: () => new Promise<never>(() => undefined),
    };
    const outcome = await new ResilientLlm(stubborn, { ...fast, timeoutMs: 30 }).run(
      request,
      fallback,
    );
    expect(outcome.meta).toMatchObject({ source: 'fallback', reason: 'timeout' });
  });

  it('returns a fixed explanation instead of raw error text', async () => {
    const client = new ScriptedLlm({ error: new LlmError('refused', 'internal detail 123') });
    const outcome = await new ResilientLlm(client, fast).run(request, fallback);
    expect(outcome.meta).toMatchObject({ detail: 'The LLM declined this request.' });
  });
});

describe('ResilientLlm journal', () => {
  it('records every call with its attempts, failures and source', async () => {
    const client = new ScriptedLlm(
      { error: new LlmError('unavailable', '529') },
      { value: { n: 1 } },
      { error: new LlmError('refused', 'no') },
    );
    const llm = new ResilientLlm(client, fast);
    await llm.run(request, fallback);
    await llm.run({ ...request, task: 'coach' }, fallback);
    const calls = llm.recentCalls();
    expect(calls).toMatchObject([
      { seq: 1, task: 't', source: 'llm', attempts: 2, failures: ['unavailable'] },
      { seq: 2, task: 'coach', source: 'fallback', reason: 'refused', failures: ['refused'] },
    ]);
    expect(llm.recentCalls(1).map((c) => c.seq)).toEqual([2]);
    expect(llm.health()).toMatchObject({
      circuit: 'closed',
      totals: { llm: 1, fallback: 1 },
    });
  });

  it('reports an open circuit and when it closes again', async () => {
    let now = 0;
    const failing = { error: new LlmError('auth', 'bad key') };
    const llm = new ResilientLlm(
      new ScriptedLlm(failing, failing),
      { ...fast, failureThreshold: 2, cooldownMs: 1000 },
      { now: () => now },
    );
    await llm.run(request, fallback);
    await llm.run(request, fallback);
    await llm.run(request, fallback);
    now = 400;
    expect(llm.health()).toMatchObject({ circuit: 'open', reopensInMs: 600 });
    expect(llm.recentCalls(2)).toMatchObject([
      { source: 'fallback', reason: 'circuit_open', attempts: 0, failures: [] },
    ]);
  });

  it('records the attempt failures when the budget runs out between attempts', async () => {
    const llm = new ResilientLlm(new ScriptedLlm({ error: new LlmError('unavailable', '529') }), {
      ...fast,
      timeoutMs: 20,
      baseBackoffMs: 200,
    });
    await llm.run(request, fallback);
    expect(llm.recentCalls()).toMatchObject([
      { source: 'fallback', reason: 'timeout', attempts: 1, failures: ['unavailable'] },
    ]);
  });

  it('keeps only the most recent calls', async () => {
    const llm = new ResilientLlm(new ScriptedLlm(), fast, { journalSize: 2 });
    for (let i = 0; i < 3; i++) await llm.run(request, fallback);
    expect(llm.recentCalls().map((c) => c.seq)).toEqual([2, 3]);
  });
});
