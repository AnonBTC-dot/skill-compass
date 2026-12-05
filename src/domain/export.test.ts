import { describe, expect, it } from 'vitest';

import { planToICalendar, planToMarkdown, sessionsFor, type ExportInput } from './export.js';
import type { Step } from './learning-path.js';
import type { StudyPlan } from './study.js';

const step = (id: string, skillName: string, hours: number, status: Step['status']): Step => ({
  id,
  skillId: id.length,
  skillName,
  fromLevel: 0,
  toLevel: 2,
  estimatedHours: hours,
  reason: 'goal',
  dependsOn: [],
  status,
});

const plan = (s: Step, topics: string[]): StudyPlan => ({
  stepId: s.id,
  skillName: s.skillName,
  fromLevel: s.fromLevel,
  toLevel: s.toLevel,
  docsUrl: 'https://example.com/docs',
  topics: topics.map((title, i) => ({ title, level: 1, done: i === 0 })),
  project: 'Build a small thing; with a twist, really.',
});

const js = step('s1', 'JavaScript', 2, 'done');
const node = step('s2', 'Node.js', 1.5, 'todo');
const input: ExportInput = {
  name: 'Lea',
  goal: 'Backend developer',
  minutesPerDay: 60,
  progress: { percent: 57, hoursRemaining: 1.5, etaDays: 2 },
  items: [
    { step: js, plan: plan(js, ['Closures', 'Promises']) },
    { step: node, plan: plan(node, ['Event loop']) },
  ],
};

describe('planToMarkdown', () => {
  it('writes a checklist with status, hours, topics, docs and project', () => {
    const md = planToMarkdown(input, '2026-12-05');
    expect(md).toContain('# Learning path: Lea → Backend developer');
    expect(md).toContain('57% done');
    expect(md).toContain('## 1. [x] JavaScript');
    expect(md).toContain('## 2. [ ] Node.js');
    expect(md).toContain('- [x] Closures');
    expect(md).toContain('- [ ] Promises');
    expect(md).toContain('[Official docs](https://example.com/docs)');
    expect(md).toContain('**Project:** Build a small thing');
  });

  it('escapes Markdown in names so they cannot add links or headings', () => {
    const md = planToMarkdown({ ...input, name: '[x](http://evil) # hi' }, '2026-12-05');
    expect(md).toContain('\\[x\\]\\(http://evil\\) \\# hi');
  });

  it('keeps names on one line so they cannot start a list or code block', () => {
    const md = planToMarkdown({ ...input, name: 'Lea\n\n1. evil\n    code' }, '2026-12-05');
    expect(md.split('\n')[0]).toBe('# Learning path: Lea 1. evil code → Backend developer');
  });
});

describe('sessionsFor', () => {
  it('rounds a step up to whole daily sessions', () => {
    expect(sessionsFor(1.5, 60)).toBe(2);
    expect(sessionsFor(2, 60)).toBe(2);
    expect(sessionsFor(0, 60)).toBe(0);
  });
});

describe('planToICalendar', () => {
  const ics = planToICalendar(input, {
    start: { year: 2026, month: 12, day: 6, hour: 19, minute: 0 },
    stamp: new Date('2026-12-05T08:00:00Z'),
    uidPrefix: 'learner-1',
  });

  it('schedules a daily block per open step, one after another', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
    const events = ics.split('BEGIN:VEVENT').length - 1;
    expect(events).toBe(1); // JavaScript is done
    expect(ics).toContain('SUMMARY:Study Node.js');
    expect(ics).toContain('DTSTART:20261206T190000');
    expect(ics).toContain('DURATION:PT60M');
    expect(ics).toContain('RRULE:FREQ=DAILY;COUNT=2');
    expect(ics).toContain('DTSTAMP:20261205T080000Z');
    expect(ics).toContain('UID:learner-1-s2@skill-compass');
  });

  it('folds lines with multi-byte characters without splitting them', () => {
    const long = planToICalendar(
      { ...input, goal: '→é🙂'.repeat(40) },
      {
        start: { year: 2026, month: 1, day: 1, hour: 0, minute: 0 },
        stamp: new Date(0),
        uidPrefix: 'u',
      },
    );
    for (const line of long.split('\r\n')) {
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
      expect(line).not.toContain('\uFFFD');
    }
    const unfolded = long.replaceAll('\r\n ', '');
    expect(unfolded).toContain('→é🙂'.repeat(40));
  });

  it('strips control characters from calendar text', () => {
    const ics = planToICalendar(
      { ...input, goal: 'a\rb\u0007c' },
      {
        start: { year: 2026, month: 1, day: 1, hour: 0, minute: 0 },
        stamp: new Date(0),
        uidPrefix: 'u',
      },
    );
    expect(ics).toContain('X-WR-CALNAME:Learning path: a\\nbc');
  });

  it('escapes text and folds long lines at 75 octets', () => {
    expect(ics).toContain('with a twist\\, really.');
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it('starts the next step the day after the previous one ends', () => {
    const both = planToICalendar(
      { ...input, items: input.items.map((i) => ({ ...i, step: { ...i.step, status: 'todo' } })) },
      {
        start: { year: 2026, month: 12, day: 30, hour: 7, minute: 30 },
        stamp: new Date('2026-12-05T08:00:00Z'),
        uidPrefix: 'x',
      },
    );
    expect(both).toContain('DTSTART:20261230T073000');
    expect(both).toContain('DTSTART:20270101T073000'); // 2 sessions later, across the year
  });
});
