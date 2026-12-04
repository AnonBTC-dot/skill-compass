import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';

import {
  LlmError,
  type LlmCallOptions,
  type LlmClient,
  type LlmRequest,
} from '../../application/agent/llm.js';

export interface AnthropicLlmOptions {
  readonly model: string;
  readonly effort: 'low' | 'medium' | 'high';
  readonly apiKey?: string;
}

/**
 * Claude adapter: structured output parsed and validated against the request's zod schema.
 * Retries and time budgets live in ResilientLlm, so the SDK's own retries are turned off.
 * Server-side fallbacks let another model answer if this one declines a request.
 */
export class AnthropicLlmClient implements LlmClient {
  readonly model: string;
  readonly #client: Anthropic;
  readonly #effort: AnthropicLlmOptions['effort'];

  constructor(options: AnthropicLlmOptions) {
    this.model = options.model;
    this.#effort = options.effort;
    this.#client = new Anthropic({
      maxRetries: 0,
      ...(options.apiKey !== undefined && { apiKey: options.apiKey }),
    });
  }

  async generate<T>(request: LlmRequest<T>, { signal }: LlmCallOptions): Promise<T> {
    let response;
    try {
      response = await this.#client.beta.messages.parse(
        {
          model: this.model,
          max_tokens: request.maxTokens ?? 4096,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: request.system,
          messages: [{ role: 'user', content: request.prompt }],
          output_config: { effort: this.#effort, format: betaZodOutputFormat(request.schema) },
        },
        { signal },
      );
    } catch (error) {
      throw mapSdkError(error);
    }

    if (response.stop_reason === 'refusal') {
      throw new LlmError('refused', 'The model declined this request');
    }
    if (response.stop_reason === 'max_tokens') {
      throw new LlmError('invalid_output', 'The answer was cut off at the token limit');
    }
    const parsed = request.schema.safeParse(response.parsed_output);
    if (!parsed.success) {
      throw new LlmError('invalid_output', 'The answer did not match the expected format', {
        cause: parsed.error,
      });
    }
    return parsed.data;
  }
}

/** Most specific SDK error first; anything unknown counts as the service being unavailable. */
export function mapSdkError(error: unknown): LlmError {
  if (error instanceof LlmError) return error;
  if (
    error instanceof Anthropic.APIUserAbortError ||
    error instanceof Anthropic.APIConnectionTimeoutError
  ) {
    return new LlmError('timeout', 'The LLM did not answer in time', { cause: error });
  }
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new LlmError('auth', 'The LLM rejected the credentials', { cause: error });
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new LlmError('rate_limited', 'The LLM rate limit was reached', { cause: error });
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new LlmError('unavailable', 'Could not reach the LLM', { cause: error });
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new LlmError('invalid_output', `The LLM rejected the request: ${error.message}`, {
      cause: error,
    });
  }
  if (error instanceof Anthropic.APIError) {
    return new LlmError('unavailable', `LLM error ${String(error.status)}`, { cause: error });
  }
  if (error instanceof SyntaxError) {
    return new LlmError('invalid_output', 'The answer was not valid JSON', { cause: error });
  }
  return new LlmError('unavailable', error instanceof Error ? error.message : String(error), {
    cause: error,
  });
}
