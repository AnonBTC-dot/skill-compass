// PostToolUse hook: run the project's own Prettier on the file the agent just edited.
// Dependency-free, Node.js 18+. Skips silently when input is unexpected or Prettier is not
// installed locally (no network download), so it never breaks the session.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

let file;
try {
  file = JSON.parse(readFileSync(0, 'utf8'))?.tool_input?.file_path;
} catch {
  process.exit(0);
}

const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const prettier = join(root, 'node_modules', 'prettier', 'bin', 'prettier.cjs');

if (
  typeof file === 'string' &&
  /\.(ts|mts|js|mjs|json|md|ya?ml|css|html)$/.test(file) &&
  existsSync(prettier)
) {
  spawnSync(process.execPath, [prettier, '--write', '--ignore-unknown', file], { stdio: 'ignore' });
}
process.exit(0);
