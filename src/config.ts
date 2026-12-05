import { z } from 'zod';

import { FAULT_MODES } from './application/agent/llm.js';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATA_DIR: z.string().default('data'),
  DATABASE_PATH: z.string().default('skill-compass.db'),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  LLM_MODEL: z.string().default('claude-opus-5-5'),
  LLM_EFFORT: z.enum(['low', 'medium', 'high']).default('low'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(20_000),
  /** Lets requests simulate LLM failures with the x-llm-fault header (demos and tests). */
  ALLOW_FAULT_HEADER: z.stringbool().optional(),
  LLM_FAULT: z.enum(FAULT_MODES).default('none'),
});

export type Config = Omit<z.infer<typeof EnvSchema>, 'ALLOW_FAULT_HEADER'> & {
  readonly ALLOW_FAULT_HEADER: boolean;
};

/** Parses and validates configuration from environment variables. Fails fast on bad input. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Treat empty values (e.g. `ANTHROPIC_API_KEY=` copied from .env.example) as unset.
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return {
    ...parsed.data,
    ALLOW_FAULT_HEADER: parsed.data.ALLOW_FAULT_HEADER ?? parsed.data.NODE_ENV !== 'production',
  };
}
