import { describe, expect, it } from 'vitest';

import { checkCommitMessage } from './check-commit-msg.js';

describe('checkCommitMessage', () => {
  it('accepts a conventional commit with decision trailers', () => {
    expect(checkCommitMessage('feat(api): add gap analysis\n\nBody.\n\nDecision: D4\n')).toEqual(
      [],
    );
  });

  it('rejects a non-conventional header', () => {
    expect(checkCommitMessage('added stuff')).toHaveLength(1);
  });

  it('rejects a malformed decision trailer', () => {
    expect(checkCommitMessage('fix: handle timeout\n\nDecision: 4')).toEqual([
      'Malformed trailer "Decision: 4", expected "Decision: D4"',
    ]);
  });

  it('ignores merge commits', () => {
    expect(checkCommitMessage("Merge branch 'main'")).toEqual([]);
  });
});
