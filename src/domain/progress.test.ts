import { describe, expect, it } from 'vitest';

import { ctx, graph, profile } from '../../test/fixtures/domain.js';
import { analyzeGaps } from './gap-analysis.js';
import { buildLearningPath, stepId } from './learning-path.js';
import {
  nextStep,
  replan,
  setStepStatus,
  setTopicDone,
  StepNotFoundError,
  summarize,
} from './progress.js';

const build = (p = profile()) => buildLearningPath(analyzeGaps(p, ctx), graph, 0);

describe('progress', () => {
  it('starts with the first prerequisite as next step', () => {
    expect(nextStep(build())?.skillName).toBe('JavaScript');
  });

  it('marks steps done and moves to the next unblocked step', () => {
    let path = build();
    path = setStepStatus(path, stepId(7), 'done');
    const summary = summarize(path, 60);
    expect(summary.completedSteps).toBe(1);
    expect(summary.next?.skillName).not.toBe('JavaScript');
    expect(summary.hoursRemaining).toBe(path.totalHours - summary.hoursDone);
    expect(summary.etaDays).toBe(Math.ceil(summary.hoursRemaining));
  });

  it('prefers the step already in progress', () => {
    const path = setStepStatus(build(), stepId(14), 'in_progress');
    expect(nextStep(path)?.skillName).toBe('PostgreSQL');
  });

  it('does not offer a step whose prerequisites are open while others are available', () => {
    const path = setStepStatus(build(), stepId(7), 'skipped');
    expect(nextStep(path)?.dependsOn.every((d) => d === 7)).toBe(true);
  });

  it('reports 100% for an empty path', () => {
    expect(summarize({ steps: [], totalHours: 0 }, 30)).toMatchObject({ percent: 100, etaDays: 0 });
  });

  it('rejects unknown steps', () => {
    expect(() => setStepStatus(build(), 'skill-999', 'done')).toThrow(StepNotFoundError);
  });

  it('keeps progress when the goal changes and reports what changed', () => {
    const before = setStepStatus(setStepStatus(build(), stepId(7), 'done'), stepId(14), 'done');
    const after = build(profile({ goal: { kind: 'stack', skillIds: [26, 13] } }));
    const result = replan(before, after);
    const status = (id: number) => result.path.steps.find((s) => s.skillId === id)?.status;
    expect(status(7)).toBe('done');
    expect(status(14)).toBe('done');
    expect(result.added).toEqual(['Docker']);
    expect(result.removed).toEqual(expect.arrayContaining(['React.js', 'Next.js']));
    expect(result.kept).toEqual(expect.arrayContaining(['JavaScript', 'TypeScript']));
  });

  it('keeps ticked study topics when the path is replanned', () => {
    const before = setTopicDone(build(), stepId(26), 'Generics', true);
    const result = replan(before, build());
    expect(result.path.steps.find((s) => s.skillId === 26)?.topicsDone).toEqual(['Generics']);
  });
});
