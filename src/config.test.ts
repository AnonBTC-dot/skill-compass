import { describe, expect, it } from 'vitest';

import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig({})).toMatchObject({ PORT: 3000, HOST: '127.0.0.1', LOG_LEVEL: 'info' });
  });

  it('coerces the port and fails fast on invalid values', () => {
    expect(loadConfig({ PORT: '8080' }).PORT).toBe(8080);
    expect(() => loadConfig({ PORT: 'nope' })).toThrow(/Invalid configuration/);
  });

  it('treats empty values as unset and validates LLM settings', () => {
    const config = loadConfig({ ANTHROPIC_API_KEY: '', LLM_FAULT: 'timeout' });
    expect(config.ANTHROPIC_API_KEY).toBeUndefined();
    expect(config).toMatchObject({ LLM_MODEL: 'claude-opus-5-5', LLM_FAULT: 'timeout' });
    expect(() => loadConfig({ LLM_FAULT: 'explode' })).toThrow(/Invalid configuration/);
  });
});
