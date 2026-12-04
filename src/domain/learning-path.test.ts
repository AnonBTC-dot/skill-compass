import { describe, expect, it } from 'vitest';

import { ctx, graph, profile } from '../../test/fixtures/domain.js';
import { analyzeGaps } from './gap-analysis.js';
import { buildLearningPath, estimateHours, experienceFactor } from './learning-path.js';

describe('buildLearningPath', () => {
  const path = buildLearningPath(analyzeGaps(profile(), ctx), graph, 0);
  const order = path.steps.map((s) => s.skillName);

  it('puts every prerequisite before the skills that build on it', () => {
    expect(order.indexOf('JavaScript')).toBeLessThan(order.indexOf('Node.js'));
    expect(order.indexOf('Node.js')).toBeLessThan(order.indexOf('Next.js'));
    expect(order.indexOf('SQL')).toBeLessThan(order.indexOf('PostgreSQL'));
  });

  it('records dependencies only on steps that are in the path', () => {
    const next = path.steps.find((s) => s.skillName === 'Next.js');
    expect(next?.dependsOn).toEqual([33, 7]);
  });

  it('estimates hours per step and in total', () => {
    const react = path.steps.find((s) => s.skillName === 'React.js');
    expect(react?.estimatedHours).toBe(4 + 8 + 14 + 24);
    expect(path.totalHours).toBe(path.steps.reduce((a, s) => a + s.estimatedHours, 0));
    expect(path.steps.every((s) => s.status === 'todo')).toBe(true);
  });

  it('makes steps cheaper with transferable skills and experience', () => {
    const gap = {
      skill: { id: 9, name: 'React.js', parentId: 7 },
      currentLevel: 0 as const,
      targetLevel: 3 as const,
      reason: 'goal' as const,
    };
    const plain = estimateHours(gap, 0);
    const withTransfer = estimateHours(
      { ...gap, transfer: { from: { id: 10, name: 'Vue.js', parentId: 7 }, discount: 0.4 } },
      0,
    );
    expect(withTransfer).toBeLessThan(plain);
    expect(estimateHours(gap, 10)).toBeLessThan(plain);
  });

  it('scales experience in steps', () => {
    expect([0, 1, 4, 8].map(experienceFactor)).toEqual([1, 0.95, 0.85, 0.75]);
  });
});
