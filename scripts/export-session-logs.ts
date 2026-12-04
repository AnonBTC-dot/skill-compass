/**
 * Copies Claude Code session logs for this project into agent-logs/, redacting home paths,
 * emails, account/user ids and anything that looks like a token, as the submission rules ask.
 *
 * Usage: npx tsx scripts/export-session-logs.ts [sourceDir]
 * Default source: ~/.claude/projects/<this repo's path with / replaced by ->
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const REDACTIONS: readonly (readonly [RegExp, string])[] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>'],
  [/sk-ant-[A-Za-z0-9_-]+/g, '<api-key>'],
  [/gh[pousr]_[A-Za-z0-9]{20,}/g, '<github-token>'],
  [/"(accountUuid|userId|organizationUuid|account_id|user_id)"\s*:\s*"[^"]*"/g, '"$1":"<id>"'],
  [/(\/Users|\/home)\/[^/"\s\\]+/g, '<home>'],
  [/[A-Z]:\\\\Users\\\\[^\\"\s]+/g, '<home>'],
];

export function redact(text: string): string {
  return REDACTIONS.reduce(
    (acc, [pattern, replacement]) => acc.replace(pattern, replacement),
    text,
  );
}

async function main(): Promise<void> {
  const repo = resolve('.');
  const source =
    process.argv[2] ?? join(homedir(), '.claude', 'projects', repo.replace(/[/\\:.]/g, '-'));
  const target = resolve('agent-logs');
  await mkdir(target, { recursive: true });

  const files = (await readdir(source)).filter((f) => f.endsWith('.jsonl'));
  for (const file of files) {
    const text = await readFile(join(source, file), 'utf8');
    await writeFile(join(target, basename(file)), redact(text));
  }
  process.stdout.write(`Exported ${String(files.length)} session log(s) to agent-logs/\n`);
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  await main();
}
