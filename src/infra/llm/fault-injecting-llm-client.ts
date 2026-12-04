import { setTimeout as sleep } from 'node:timers/promises';

import {
  LlmError,
  type FaultMode,
  type LlmCallOptions,
  type LlmClient,
  type LlmRequest,
} from '../../application/agent/llm.js';

/**
 * Decorator that simulates LLM failures on demand, so the fallback path can be shown live
 * and tested without a network. The fault comes from the request, or from a default mode.
 */
export class FaultInjectingLlmClient implements LlmClient {
  readonly #inner: LlmClient;
  readonly #defaultMode: FaultMode;
  readonly #slowMs: number;

  constructor(inner: LlmClient, defaultMode: FaultMode = 'none', slowMs = 3_000) {
    this.#inner = inner;
    this.#defaultMode = defaultMode;
    this.#slowMs = slowMs;
  }

  get model(): string {
    return this.#inner.model;
  }

  async generate<T>(request: LlmRequest<T>, options: LlmCallOptions): Promise<T> {
    const mode = options.fault && options.fault !== 'none' ? options.fault : this.#defaultMode;
    switch (mode) {
      case 'none':
        return this.#inner.generate(request, options);
      case 'timeout':
        await sleep(24 * 60 * 60 * 1000, undefined, { signal: options.signal }).catch(
          () => undefined,
        );
        throw new LlmError('timeout', 'Simulated: the LLM did not answer in time');
      case 'error':
        throw new LlmError('unavailable', 'Simulated: the LLM returned 529 overloaded');
      case 'refusal':
        throw new LlmError('refused', 'Simulated: the model declined this request');
      case 'invalid': {
        const parsed = request.schema.safeParse({ garbage: true });
        if (parsed.success) return parsed.data;
        throw new LlmError(
          'invalid_output',
          'Simulated: the answer did not match the expected format',
        );
      }
      case 'slow':
        await sleep(this.#slowMs, undefined, { signal: options.signal }).catch(() => undefined);
        return this.#inner.generate(request, options);
    }
  }
}
