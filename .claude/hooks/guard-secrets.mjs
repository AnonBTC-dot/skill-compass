// PreToolUse hook: refuse edits to files that may hold secrets, and content that looks like a key.
// Exit code 2 blocks the tool call and shows stderr to the agent.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const input = JSON.parse(readFileSync(0, 'utf8'));
const file = input.tool_input?.file_path ?? '';
const content = [input.tool_input?.content, input.tool_input?.new_string]
  .filter((v) => typeof v === 'string')
  .join('\n');

const name = basename(file);
if (/^\.env(\..*)?$/.test(name) && name !== '.env.example') {
  process.stderr.write(`Blocked: ${name} may contain secrets. Edit .env.example instead.\n`);
  process.exit(2);
}
if (/sk-ant-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}/.test(content)) {
  process.stderr.write(
    'Blocked: the content looks like an API key or token. Use config/env instead.\n',
  );
  process.exit(2);
}
