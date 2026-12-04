// PostToolUse hook: run Prettier on the file the agent just edited, so diffs stay clean.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const input = JSON.parse(readFileSync(0, 'utf8'));
const file = input.tool_input?.file_path;
if (typeof file === 'string' && /\.(ts|mts|js|mjs|json|md|ya?ml|css|html)$/.test(file)) {
  spawnSync('npx', ['prettier', '--write', '--ignore-unknown', file], { stdio: 'ignore' });
}
