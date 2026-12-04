// PreToolUse hook: refuse edits to files that may hold secrets, and content that looks like a key.
// Dependency-free, Node.js 18+. Exit code 2 blocks the tool call and shows stderr to the agent;
// any unexpected input exits 0 so the hook never breaks the session.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

function readInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return undefined;
  }
}

const input = readInput();
const toolInput = input?.tool_input ?? {};
const file = typeof toolInput.file_path === 'string' ? toolInput.file_path : '';
const content = [toolInput.content, toolInput.new_string]
  .filter((value) => typeof value === 'string')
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
process.exit(0);
