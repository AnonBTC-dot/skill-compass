import { setTimeout as sleep } from 'node:timers/promises';

import {
  FAILURE_MESSAGES,
  LlmError,
  SERVICE_FAILURES,
  type FaultMode,
  type LlmClient,
  type LlmFailureKind,
  type LlmRequest,
} from './llm.js';

/** Which source produced an agent answer. Every agent response carries one. */
export type AgentSource =
  | {
      readonly source: 'llm';
      readonly model: string;
      readonly attempts: number;
      readonly latencyMs: number;
    }
  | {
      readonly source: 'fallback';
      /** `not_needed`: the plan alone answered and the LLM was not called. */
      readonly reason: LlmFailureKind | 'not_needed';
      readonly detail: string;
      readonly attempts: number;
      readonly latencyMs: number;
    };

export interface AgentOutcome<T> {
  readonly value: T;
  readonly meta: AgentSource;
}

export interface ResilienceOptions {
  /** Budget for the whole call, retries included. */
  readonly timeoutMs: number;
  readonly maxAttempts: number;
  readonly baseBackoffMs: number;
  /** Consecutive failures that open the circuit. */
  readonly failureThreshold: number;
  readonly cooldownMs: number;
}

export const DEFAULT_RESILIENCE: ResilienceOptions = {
  timeoutMs: 20_000,
  maxAttempts: 2,
  baseBackoffMs: 300,
  failureThreshold: 3,
  cooldownMs: 30_000,
};

export interface RunOptions<T> {
  readonly fault?: FaultMode;
  readonly accept?: (value: T) => string | undefined;
}

export interface Logger {
  warn(obj: object, msg: string): void;
  info(obj: object, msg: string): void;
}

/**
 * Wraps an LlmClient with a time budget, retries with jittered backoff, and a circuit
 * breaker. `run` never throws because of the LLM: on any failure it returns the
 * deterministic fallback and says why.
 */
export class ResilientLlm {
  readonly #client: LlmClient;
  readonly #options: ResilienceOptions;
  readonly #now: () => number;
  readonly #log: Logger | undefined;
  #consecutiveFailures = 0;
  #openUntil = 0;

  constructor(
    client: LlmClient,
    options: Partial<ResilienceOptions> = {},
    deps: { readonly now?: () => number; readonly log?: Logger } = {},
  ) {
    this.#client = client;
    this.#options = { ...DEFAULT_RESILIENCE, ...options };
    this.#now = deps.now ?? Date.now;
    this.#log = deps.log;
  }

  get circuitOpen(): boolean {
    return this.#now() < this.#openUntil;
  }

  /**
   * @param accept extra semantic check on a schema-valid answer; returning a message
   *   rejects the answer as invalid output (and retries).
   */
  async run<T>(
    request: LlmRequest<T>,
    fallback: () => T,
    { fault = 'none', accept }: RunOptions<T> = {},
  ): Promise<AgentOutcome<T>> {
    const started = this.#now();
    const elapsed = (): number => this.#now() - started;
    const fail = (error: LlmError, attempts: number): AgentOutcome<T> => {
      this.#log?.warn(
        { task: request.task, reason: error.kind, attempts, err: error.message },
        'LLM call failed, using deterministic fallback',
      );
      return {
        value: fallback(),
        meta: {
          source: 'fallback',
          reason: error.kind,
          detail: FAILURE_MESSAGES[error.kind],
          attempts,
          latencyMs: elapsed(),
        },
      };
    };

    if (this.circuitOpen) {
      return fail(
        new LlmError('circuit_open', 'Too many recent LLM failures; skipping the call'),
        0,
      );
    }

    const budget = AbortSignal.timeout(this.#options.timeoutMs);
    const expired = (): boolean => budget.aborted;
    let attempts = 0;
    for (;;) {
      attempts++;
      try {
        const value = await withDeadline(
          this.#client.generate(request, { signal: budget, fault }),
          budget,
        );
        const problem = accept?.(value);
        if (problem !== undefined) throw new LlmError('invalid_output', problem);
        this.#consecutiveFailures = 0;
        this.#log?.info(
          { task: request.task, attempts, latencyMs: elapsed() },
          'LLM call succeeded',
        );
        return {
          value,
          meta: { source: 'llm', model: this.#client.model, attempts, latencyMs: elapsed() },
        };
      } catch (caught) {
        const error = toLlmError(caught, budget);
        const lastAttempt = attempts >= this.#options.maxAttempts || budget.aborted;
        if (!error.retryable || lastAttempt) {
          if (SERVICE_FAILURES.has(error.kind)) this.#recordFailure();
          return fail(error, attempts);
        }
        await this.#backoff(attempts, budget);
        if (expired()) {
          this.#recordFailure();
          return fail(new LlmError('timeout', 'Time budget ran out between attempts'), attempts);
        }
      }
    }
  }

  #recordFailure(): void {
    this.#consecutiveFailures++;
    if (this.#consecutiveFailures >= this.#options.failureThreshold) {
      this.#openUntil = this.#now() + this.#options.cooldownMs;
      this.#consecutiveFailures = 0;
    }
  }

  async #backoff(attempt: number, signal: AbortSignal): Promise<void> {
    const delay = this.#options.baseBackoffMs * 2 ** (attempt - 1) * (0.5 + Math.random());
    try {
      await sleep(delay, undefined, { signal });
    } catch {
      // The budget ran out while waiting; the next attempt sees the aborted signal.
    }
  }
}

/** Enforces the budget even if a client ignores its abort signal. */
function withDeadline<T>(work: Promise<T>, budget: AbortSignal): Promise<T> {
  if (budget.aborted) return Promise.reject(new LlmError('timeout', 'Time budget ran out'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(new LlmError('timeout', 'The LLM did not answer in time'));
    };
    budget.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => {
      budget.removeEventListener('abort', onAbort);
    });
  });
}

function toLlmError(error: unknown, budget: AbortSignal): LlmError {
  if (error instanceof LlmError) return error;
  if (budget.aborted)
    return new LlmError('timeout', 'The LLM did not answer in time', { cause: error });
  const message = error instanceof Error ? error.message : String(error);
  return new LlmError('unavailable', message, { cause: error });
}
