import { describe, expect, it } from 'vitest';

import { graph } from '../../test/fixtures/domain.js';
import type { Step } from './learning-path.js';
import { setTopicDone } from './progress.js';
import { studyPlan, topicLevel, type StudyGuide } from './study.js';
import { withTotals } from './learning-path.js';

const guide: StudyGuide = {
  docsUrl: 'https://docs.docker.com/get-started/',
  topics: ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8'],
};

function step(overrides: Partial<Step> = {}): Step {
  return {
    id: 'skill-13',
    skillId: 13,
    skillName: 'Docker',
    fromLevel: 0,
    toLevel: 3,
    estimatedHours: 24,
    reason: 'goal',
    dependsOn: [],
    status: 'todo',
    ...overrides,
  };
}

describe('topicLevel', () => {
  it('spreads eight topics over five levels, basics first', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => topicLevel(i, 8))).toEqual([1, 1, 2, 2, 3, 4, 4, 5]);
  });
});

describe('studyPlan', () => {
  it('lists the topics between the current and the target level, with the docs link', () => {
    const plan = studyPlan(step({ fromLevel: 1, toLevel: 3 }), guide, graph);
    expect(plan.topics.map((t) => t.title)).toEqual(['T3', 'T4', 'T5']);
    expect(plan.topics.map((t) => t.level)).toEqual([2, 2, 3]);
    expect(plan.docsUrl).toBe(guide.docsUrl);
    expect(plan.project).toMatch(/Docker/);
  });

  it('marks the topics the learner has ticked', () => {
    const plan = studyPlan(step({ topicsDone: ['T2'] }), guide, graph);
    expect(plan.topics.filter((t) => t.done).map((t) => t.title)).toEqual(['T2']);
  });

  it('falls back to generic topics when the skill has no guide', () => {
    const plan = studyPlan(step(), undefined, graph);
    expect(plan.docsUrl).toBeUndefined();
    expect(plan.topics.length).toBeGreaterThan(0);
    expect(plan.topics[0]?.title).toMatch(/Docker/);
  });
});

describe('setTopicDone', () => {
  it('ticks and unticks a topic without duplicates', () => {
    const path = withTotals([step()]);
    const ticked = setTopicDone(setTopicDone(path, 'skill-13', 'T1', true), 'skill-13', 'T1', true);
    expect(ticked.steps[0]?.topicsDone).toEqual(['T1']);
    expect(setTopicDone(ticked, 'skill-13', 'T1', false).steps[0]?.topicsDone).toEqual([]);
  });
});
