import { LlmError, type LlmClient } from '../../application/agent/llm.js';

/** Used when no API key is set: every call goes straight to the deterministic fallback. */
export class UnconfiguredLlmClient implements LlmClient {
  readonly model = 'none';

  generate<T>(): Promise<T> {
    return Promise.reject(
      new LlmError('not_configured', 'No ANTHROPIC_API_KEY is set; using the built-in planner'),
    );
  }
}
