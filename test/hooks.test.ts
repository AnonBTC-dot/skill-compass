import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const runner = resolve('.claude/hooks/run-node.sh');

function runHook(hook: string, stdin: string, path = process.env['PATH'] ?? '') {
  return spawnSync('/bin/sh', [runner, hook], {
    input: stdin,
    encoding: 'utf8',
    env: { PATH: path, CLAUDE_PROJECT_DIR: resolve('.') },
  });
}

const editEnv = JSON.stringify({ tool_input: { file_path: '/repo/.env', content: 'X=1' } });

describe('Claude Code hooks', () => {
  it('blocks edits to .env files with exit code 2', () => {
    const result = runHook('guard-secrets.mjs', editEnv);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Blocked/);
  });

  it('blocks content that looks like an API key', () => {
    const input = JSON.stringify({
      tool_input: { file_path: 'src/a.ts', content: 'const k = "sk-ant-api03-abcdefghijkl"' },
    });
    expect(runHook('guard-secrets.mjs', input).status).toBe(2);
  });

  it('allows normal edits', () => {
    const input = JSON.stringify({ tool_input: { file_path: 'src/a.ts', content: 'export {}' } });
    expect(runHook('guard-secrets.mjs', input).status).toBe(0);
  });

  it('exits 0 on malformed input', () => {
    expect(runHook('guard-secrets.mjs', 'not json').status).toBe(0);
    expect(runHook('format.mjs', 'not json').status).toBe(0);
  });

  it('skips gracefully with exit 0 when Node.js is not on PATH', () => {
    const result = runHook('guard-secrets.mjs', editEnv, '/nonexistent');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Node\.js not found/);
  });
});
