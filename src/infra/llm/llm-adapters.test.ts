import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { LlmError } from '../../application/agent/llm.js';
import { ScriptedLlm } from '../../../test/fixtures/scripted-llm.js';
import { mapSdkError } from './anthropic-llm-client.js';
import { FaultInjectingLlmClient } from './fault-injecting-llm-client.js';
import { UnconfiguredLlmClient } from './unconfigured-llm-client.js';

const request = { task: 't', system: 's', prompt: 'p', schema: z.object({ ok: z.boolean() }) };
const signal = new AbortController().signal;

describe('mapSdkError', () => {
  it.each([
    [new Anthropic.APIConnectionTimeoutError(), 'timeout'],
    [new Anthropic.APIUserAbortError(), 'timeout'],
    [new Anthropic.APIConnectionError({ message: 'reset' }), 'unavailable'],
    [new SyntaxError('bad json'), 'invalid_output'],
    [new Error('weird'), 'unavailable'],
    [new LlmError('refused', 'no'), 'refused'],
    [new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key', new Headers()), 'auth'],
  ])('maps %s to %s', (error, kind) => {
    expect(mapSdkError(error).kind).toBe(kind);
  });
});

describe('UnconfiguredLlmClient', () => {
  it('always reports that no key is configured', async () => {
    await expect(new UnconfiguredLlmClient().generate()).rejects.toMatchObject({
      kind: 'not_configured',
    });
  });
});

describe('FaultInjectingLlmClient', () => {
  it('passes through when no fault is set', async () => {
    const client = new FaultInjectingLlmClient(new ScriptedLlm({ value: { ok: true } }));
    expect(await client.generate(request, { signal })).toEqual({ ok: true });
    expect(client.model).toBe('scripted-model');
  });

  it('uses the default mode, and a per-request fault overrides it', async () => {
    const client = new FaultInjectingLlmClient(new ScriptedLlm({ value: { ok: true } }), 'error');
    await expect(client.generate(request, { signal })).rejects.toMatchObject({
      kind: 'unavailable',
    });
    await expect(client.generate(request, { signal, fault: 'refusal' })).rejects.toMatchObject({
      kind: 'refused',
    });
  });

  it('times out when the budget aborts', async () => {
    const client = new FaultInjectingLlmClient(new ScriptedLlm());
    await expect(
      client.generate(request, { signal: AbortSignal.timeout(10), fault: 'timeout' }),
    ).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('delays and then answers in slow mode', async () => {
    const client = new FaultInjectingLlmClient(new ScriptedLlm({ value: { ok: true } }), 'none', {
      slowMs: 5,
    });
    expect(await client.generate(request, { signal, fault: 'slow' })).toEqual({ ok: true });
  });

  it('produces output that fails the schema in invalid mode', async () => {
    const client = new FaultInjectingLlmClient(new ScriptedLlm());
    await expect(client.generate(request, { signal, fault: 'invalid' })).rejects.toMatchObject({
      kind: 'invalid_output',
    });
  });

  it('in chaos mode fails some calls at random and passes the rest through', async () => {
    // Scripted dice: 0.1 < 0.4 fails (then 0.0 picks the first failure), 0.9 passes.
    const dice = [0.1, 0.0, 0.9];
    const client = new FaultInjectingLlmClient(new ScriptedLlm({ value: { ok: true } }), 'none', {
      random: () => dice.shift() ?? 0.99,
    });
    await expect(client.generate(request, { signal, fault: 'chaos' })).rejects.toMatchObject({
      kind: 'unavailable',
    });
    expect(await client.generate(request, { signal, fault: 'chaos' })).toEqual({ ok: true });
  });

  it('never fails in chaos mode at rate 0 and always fails at rate 1', async () => {
    const inner = new ScriptedLlm({ value: { ok: true } });
    const calm = new FaultInjectingLlmClient(inner, 'chaos', { chaosRate: 0 });
    expect(await calm.generate(request, { signal })).toEqual({ ok: true });
    const wild = new FaultInjectingLlmClient(inner, 'chaos', { chaosRate: 1 });
    await expect(wild.generate(request, { signal })).rejects.toBeInstanceOf(LlmError);
  });
});
