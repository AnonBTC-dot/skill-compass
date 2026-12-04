/**
 * commit-msg hook: enforces Conventional Commits and well-formed `Decision: Dn` trailers,
 * which link commits to entries in .worklog/README.md.
 */
import { readFileSync } from 'node:fs';

const HEADER =
  /^(feat|fix|test|chore|docs|refactor|perf|build|ci|style|revert)(\([\w-]+\))?!?: .{3,72}$/;
const DECISION_VALID = /^Decision: D\d+$/;

export function checkCommitMessage(message: string): readonly string[] {
  const lines = message
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .map((line) => line.trimEnd());
  const errors: string[] = [];
  const header = lines[0] ?? '';
  if (header.startsWith('Merge ') || header.startsWith('Revert ')) return errors;
  if (!HEADER.test(header)) {
    errors.push(`Header must look like "feat: add gap analysis" (got "${header}")`);
  }
  for (const line of lines.filter((l) => l.startsWith('Decision:'))) {
    if (!DECISION_VALID.test(line))
      errors.push(`Malformed trailer "${line}", expected "Decision: D4"`);
  }
  return errors;
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  const file = process.argv[2];
  if (file === undefined) throw new Error('Usage: check-commit-msg <message-file>');
  const errors = checkCommitMessage(readFileSync(file, 'utf8'));
  if (errors.length > 0) {
    process.stderr.write(`${errors.join('\n')}\n`);
    process.exit(1);
  }
}
