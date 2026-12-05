import { describe, expect, it } from 'vitest';

import { mentionedSteps, parseIntent } from './chat-intents.js';
import type { LearningPath, Step } from './learning-path.js';

const step = (id: number, skillName: string): Step => ({
  id: `s${String(id)}`,
  skillId: id,
  skillName,
  fromLevel: 0,
  toLevel: 3,
  estimatedHours: 10,
  reason: 'goal',
  dependsOn: [],
  status: 'todo',
});

const path: LearningPath = {
  steps: [
    step(1, 'JavaScript'),
    step(2, 'Java'),
    step(3, 'React'),
    step(4, 'React Native'),
    step(5, 'Node.js'),
  ],
  totalHours: 50,
};

describe('mentionedSteps', () => {
  it('finds whole skill names in the order they appear, preferring the longest', () => {
    const names = mentionedSteps('react native after javascript, not java', path.steps).map(
      (s) => s.skillName,
    );
    expect(names).toEqual(['React Native', 'JavaScript', 'Java']);
  });

  it('matches names with dots and ignores substrings of other words', () => {
    expect(mentionedSteps('node.js and reactive things', path.steps).map((s) => s.id)).toEqual([
      's5',
    ]);
  });
});

describe('parseIntent', () => {
  it('marks a named step done, in English or Spanish', () => {
    expect(parseIntent("I'm done with React", path)).toEqual([
      { tool: 'set_status', stepId: 's3', status: 'done' },
    ]);
    expect(parseIntent('ya terminé Node.js', path)).toEqual([
      { tool: 'set_status', stepId: 's5', status: 'done' },
    ]);
  });

  it('skips, starts and reopens steps', () => {
    expect(parseIntent('I already know Java', path)).toEqual([
      { tool: 'set_status', stepId: 's2', status: 'skipped' },
    ]);
    expect(parseIntent('starting JavaScript today', path)).toEqual([
      { tool: 'set_status', stepId: 's1', status: 'in_progress' },
    ]);
    expect(parseIntent('React is not done yet', path)).toEqual([
      { tool: 'set_status', stepId: 's3', status: 'todo' },
    ]);
    expect(parseIntent('undo React', path)).toEqual([
      { tool: 'set_status', stepId: 's3', status: 'todo' },
    ]);
  });

  it('moves one step before another', () => {
    expect(parseIntent('I want Node.js before React', path)).toEqual([
      { tool: 'move_before', stepId: 's5', before: 's3' },
    ]);
  });

  it('changes the daily minutes, within limits', () => {
    expect(parseIntent('I only have 45 minutes a day', path)).toEqual([
      { tool: 'set_minutes', minutesPerDay: 45 },
    ]);
    expect(parseIntent('tengo 999 min al día', path)).toEqual([
      { tool: 'set_minutes', minutesPerDay: 600 },
    ]);
  });

  it('ignores minutes that are not a daily budget', () => {
    expect(parseIntent('I finished React in 30 minutes', path)).toEqual([
      { tool: 'set_status', stepId: 's3', status: 'done' },
    ]);
  });

  it('gives each named step the status word nearest to it', () => {
    expect(parseIntent('I finished React, now starting Node.js', path)).toEqual([
      { tool: 'set_status', stepId: 's3', status: 'done' },
      { tool: 'set_status', stepId: 's5', status: 'in_progress' },
    ]);
  });

  it('reads "first" as order of events, not a move', () => {
    expect(parseIntent('I finished React first, then Node.js', path)).toEqual([
      { tool: 'set_status', stepId: 's3', status: 'done' },
      { tool: 'set_status', stepId: 's5', status: 'done' },
    ]);
  });

  it('opens the study plan when asked what to study', () => {
    expect(parseIntent('what should I study for React Native?', path)).toEqual([
      { tool: 'open_study', stepId: 's4' },
    ]);
  });

  it('returns nothing it does not understand', () => {
    expect(parseIntent('hello there', path)).toEqual([]);
    expect(parseIntent("I'm done", path)).toEqual([]);
  });
});
