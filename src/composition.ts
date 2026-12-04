import { AgentService } from './application/agent/agent-service.js';
import type { LlmClient } from './application/agent/llm.js';
import { ResilientLlm, type Logger } from './application/agent/resilient-llm.js';
import type { LearnerRepository } from './application/ports.js';
import { LearnerService } from './application/learner-service.js';
import type { Config } from './config.js';
import type { GapContext } from './domain/gap-analysis.js';
import type { AppDependencies } from './http/app.js';
import { AnthropicLlmClient } from './infra/llm/anthropic-llm-client.js';
import { FaultInjectingLlmClient } from './infra/llm/fault-injecting-llm-client.js';
import { UnconfiguredLlmClient } from './infra/llm/unconfigured-llm-client.js';

/** Wires the application from config. Kept apart from main.ts so tests can reuse it. */
export function compose(
  config: Pick<
    Config,
    | 'ANTHROPIC_API_KEY'
    | 'LLM_MODEL'
    | 'LLM_EFFORT'
    | 'LLM_TIMEOUT_MS'
    | 'LLM_FAULT'
    | 'ALLOW_FAULT_HEADER'
  >,
  catalog: GapContext,
  repository: LearnerRepository,
  log?: Logger,
): AppDependencies {
  const base: LlmClient =
    config.ANTHROPIC_API_KEY === undefined
      ? new UnconfiguredLlmClient()
      : new AnthropicLlmClient({
          model: config.LLM_MODEL,
          effort: config.LLM_EFFORT,
          apiKey: config.ANTHROPIC_API_KEY,
        });
  const client = new FaultInjectingLlmClient(base, config.LLM_FAULT);
  const llm = new ResilientLlm(client, { timeoutMs: config.LLM_TIMEOUT_MS }, log ? { log } : {});
  const service = new LearnerService({ repository, catalog });
  return {
    service,
    agent: new AgentService({ llm, learners: service }),
    llm,
    model: client.model,
    allowFaultHeader: config.ALLOW_FAULT_HEADER,
  };
}
