import { describe, expect, it } from 'vitest';

import { redact } from './export-session-logs.js';

describe('redact', () => {
  it('removes emails, keys, ids and home paths', () => {
    const line = JSON.stringify({
      cwd: '/home/alice/code/skill-compass',
      userId: 'abc-123',
      text: 'mail bob@example.com key sk-ant-api03-SECRET_value',
    });
    const out = redact(line);
    expect(out).not.toMatch(/alice|bob@example\.com|SECRET|abc-123/);
    expect(out).toContain('<home>/code/skill-compass');
  });
});
