import type { z } from 'zod';

/** What went wrong with an LLM call, in terms the service can act on. */
export const LLM_FAILURE_KINDS = [
  'not_configured',
  'timeout',
  'unavailable',
  'rate_limited',
  'auth',
  'refused',
  'invalid_output',
  'bad_request',
  'circuit_open',
] as const;
export type LlmFailureKind = (typeof LLM_FAILURE_KINDS)[number];

/** Failures that say the LLM service itself is unhealthy, as opposed to this one request. */
export const SERVICE_FAILURES: ReadonlySet<LlmFailureKind> = new Set([
  'timeout',
  'unavailable',
  'rate_limited',
  'auth',
]);

/** Safe, fixed explanations for API clients; raw error text stays in the logs. */
export const FAILURE_MESSAGES: Readonly<Record<LlmFailureKind, string>> = {
  not_configured: 'No LLM is configured, so the built-in planner answered.',
  timeout: 'The LLM did not answer in time.',
  unavailable: 'The LLM service is unavailable right now.',
  rate_limited: 'The LLM rate limit was reached.',
  auth: 'The LLM credentials were rejected.',
  refused: 'The LLM declined this request.',
  invalid_output: 'The LLM answer did not match the expected format.',
  bad_request: 'The LLM could not process this request.',
  circuit_open: 'The LLM failed several times recently, so it is paused for a moment.',
};

export class LlmError extends Error {
  override readonly name = 'LlmError';
  constructor(
    readonly kind: LlmFailureKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }

  /** Worth another attempt: the same request may succeed a moment later. */
  get retryable(): boolean {
    return (
      this.kind === 'timeout' ||
      this.kind === 'unavailable' ||
      this.kind === 'rate_limited' ||
      this.kind === 'invalid_output'
    );
  }
}

/** Simulated failures for demos and tests, selected per request. */
export const FAULT_MODES = [
  'none',
  'timeout',
  'error',
  'invalid',
  'refusal',
  'slow',
  'chaos',
] as const;
export type FaultMode = (typeof FAULT_MODES)[number];

export interface LlmRequest<T> {
  /** Short name used in logs, e.g. "goal-from-text". */
  readonly task: string;
  readonly system: string;
  readonly prompt: string;
  readonly schema: z.ZodType<T>;
  readonly maxTokens?: number;
}

export interface LlmCallOptions {
  readonly signal: AbortSignal;
  readonly fault?: FaultMode;
}

/**
 * Port for structured LLM calls. Implementations either return a value that matches
 * `request.schema` or throw an `LlmError`; they never return unvalidated data.
 */
export interface LlmClient {
  readonly model: string;
  generate<T>(request: LlmRequest<T>, options: LlmCallOptions): Promise<T>;
}
