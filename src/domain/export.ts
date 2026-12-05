import type { Step } from './learning-path.js';
import type { StudyPlan } from './study.js';

/** What an export needs: plain data, so the formats stay pure and testable. */
export interface ExportInput {
  readonly name: string;
  readonly goal: string;
  readonly minutesPerDay: number;
  readonly progress: {
    readonly percent: number;
    readonly hoursRemaining: number;
    readonly etaDays: number;
  };
  readonly items: readonly { readonly step: Step; readonly plan: StudyPlan }[];
}

/** A wall-clock time with no time zone: calendars show it at that hour wherever the user is. */
export interface LocalDateTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

const UTF8 = new TextEncoder();
const FINISHED = new Set<Step['status']>(['done', 'skipped']);

/** The learning path as a Markdown checklist, for notes apps, a repo or a print-out. */
export function planToMarkdown(input: ExportInput, generatedOn: string): string {
  const { progress } = input;
  const lines = [
    `# Learning path: ${escapeMd(input.name)} → ${escapeMd(input.goal)}`,
    '',
    `${String(progress.percent)}% done · ${String(progress.hoursRemaining)} hours left · about ${String(progress.etaDays)} days at ${String(input.minutesPerDay)} minutes a day.`,
    '',
    `_Exported from skill-compass on ${generatedOn}._`,
  ];
  input.items.forEach(({ step, plan }, i) => {
    const box = step.status === 'done' ? '[x]' : '[ ]';
    const note =
      step.status === 'skipped'
        ? ' (skipped)'
        : step.status === 'in_progress'
          ? ' (in progress)'
          : '';
    lines.push(
      '',
      `## ${String(i + 1)}. ${box} ${escapeMd(step.skillName)}${note}`,
      '',
      `Level ${String(step.fromLevel)} → ${String(step.toLevel)} · ${String(step.estimatedHours)} hours${step.transferFrom ? ` · builds on ${escapeMd(step.transferFrom)}` : ''}`,
      '',
      ...plan.topics.map(
        (t) => `- ${t.done ? '[x]' : '[ ]'} ${escapeMd(t.title)} (level ${String(t.level)})`,
      ),
      '',
      `**Project:** ${escapeMd(plan.project)}`,
    );
    if (plan.docsUrl !== undefined) lines.push('', `[Official docs](${plan.docsUrl})`);
  });
  return `${lines.join('\n')}\n`;
}

/** Daily study sessions a step needs at this budget, rounded up. */
export function sessionsFor(hours: number, minutesPerDay: number): number {
  return Math.ceil((hours * 60) / minutesPerDay);
}

/**
 * The open steps as an iCalendar file: one daily study block per step, each step starting the
 * day after the previous one ends. Times are floating (no time zone), as RFC 5545 allows, so
 * 19:00 means 19:00 on the learner's own calendar.
 */
export function planToICalendar(
  input: ExportInput,
  options: { readonly start: LocalDateTime; readonly stamp: Date; readonly uidPrefix: string },
): string {
  const { start, stamp, uidPrefix } = options;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//skill-compass//learning path//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(`Learning path: ${input.goal}`)}`,
  ];
  let dayOffset = 0;
  for (const { step, plan } of input.items) {
    if (FINISHED.has(step.status)) continue;
    const sessions = sessionsFor(step.estimatedHours, input.minutesPerDay);
    if (sessions === 0) continue;
    const topics = plan.topics.map((t) => t.title).join(', ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uidPrefix}-${step.id}@skill-compass`,
      `DTSTAMP:${utcStamp(stamp)}`,
      `DTSTART:${localStamp(addDays(start, dayOffset))}`,
      `DURATION:PT${String(input.minutesPerDay)}M`,
      `RRULE:FREQ=DAILY;COUNT=${String(sessions)}`,
      `SUMMARY:${escapeText(`Study ${step.skillName}`)}`,
      `DESCRIPTION:${escapeText(`Level ${String(step.fromLevel)} → ${String(step.toLevel)}, ${String(step.estimatedHours)} hours.\nTopics: ${topics}\nProject: ${plan.project}${plan.docsUrl ? `\nDocs: ${plan.docsUrl}` : ''}`)}`,
      'END:VEVENT',
    );
    dayOffset += sessions;
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

/** Backslash-escapes characters that would start Markdown syntax. */
function escapeMd(text: string): string {
  // One line only, so a name can never start a block (a list, a heading, code); then
  // escape the inline syntax.
  return text.replace(/\s+/g, ' ').replace(/[\\`*_{}[\]()#+\-!|<>]/g, '\\$&');
}

/** RFC 5545 TEXT escaping. */
function escapeText(text: string): string {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/(?!\t)\p{Cc}/gu, ''); // TEXT allows no control characters but tab
}

/** Folds a content line into chunks of at most 75 octets, never splitting a character. */
function fold(line: string): string {
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = UTF8.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (size + bytes > limit) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function addDays(start: LocalDateTime, days: number): LocalDateTime {
  const date = new Date(Date.UTC(start.year, start.month - 1, start.day + days));
  return {
    ...start,
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

function localStamp(t: LocalDateTime): string {
  return `${pad(t.year, 4)}${pad(t.month)}${pad(t.day)}T${pad(t.hour)}${pad(t.minute)}00`;
}

function utcStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}
