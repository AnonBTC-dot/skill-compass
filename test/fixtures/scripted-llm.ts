import {
  LlmError,
  type LlmCallOptions,
  type LlmClient,
  type LlmRequest,
} from '../../src/application/agent/llm.js';

type Step = { readonly value: unknown } | { readonly error: Error } | 'hang';

/** Fake LLM that replays a script of answers, errors or hangs, and records each request. */
export class ScriptedLlm implements LlmClient {
  readonly model = 'scripted-model';
  readonly requests: LlmRequest<unknown>[] = [];
  readonly #script: Step[];

  constructor(...script: Step[]) {
    this.#script = script;
  }

  /** Adds answers after construction, e.g. once ids created by the test are known. */
  enqueue(...steps: Step[]): void {
    this.#script.push(...steps);
  }

  async generate<T>(request: LlmRequest<T>, { signal }: LlmCallOptions): Promise<T> {
    this.requests.push(request);
    const step = this.#script.shift() ?? { error: new Error('script exhausted') };
    if (step === 'hang') {
      await new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });
      throw new Error('unreachable');
    }
    if ('error' in step) throw step.error;
    const parsed = request.schema.safeParse(step.value);
    if (!parsed.success) throw new LlmError('invalid_output', 'schema mismatch');
    return parsed.data;
  }
}
