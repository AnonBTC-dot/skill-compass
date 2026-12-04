import { describe, expect, it } from 'vitest';

import { ctx, profile } from '../../test/fixtures/domain.js';
import { analyzeGaps, UnknownRoleError } from './gap-analysis.js';

const names = (gaps: readonly { skill: { name: string } }[]): string[] =>
  gaps.map((g) => g.skill.name).sort();

describe('analyzeGaps', () => {
  it('lists goal skills and their graph ancestors as prerequisites for a beginner', () => {
    const { gaps } = analyzeGaps(profile(), ctx);
    expect(names(gaps)).toEqual(
      ['JavaScript', 'Next.js', 'Node.js', 'PostgreSQL', 'React.js', 'SQL', 'TypeScript'].sort(),
    );
    const js = gaps.find((g) => g.skill.name === 'JavaScript');
    expect(js).toMatchObject({ reason: 'prerequisite', targetLevel: 2, currentLevel: 0 });
  });

  it('skips skills already at the target level and reports them as covered', () => {
    const p = profile({
      skills: [
        { skillId: 7, level: 4 },
        { skillId: 26, level: 3 },
      ],
    });
    const { gaps, alreadyCovered } = analyzeGaps(p, ctx);
    expect(names(gaps)).not.toContain('JavaScript');
    expect(names(gaps)).not.toContain('TypeScript');
    expect(alreadyCovered.map((c) => c.skill.name)).toEqual(['TypeScript']);
  });

  it('keeps skills below the target as upgrades', () => {
    const { gaps } = analyzeGaps(profile({ skills: [{ skillId: 9, level: 2 }] }), ctx);
    expect(gaps.find((g) => g.skill.name === 'React.js')).toMatchObject({
      currentLevel: 2,
      targetLevel: 4,
    });
  });

  it('credits transferable knowledge from the same family', () => {
    const p = profile({ skills: [{ skillId: 10, level: 4 }] });
    const react = analyzeGaps(p, ctx).gaps.find((g) => g.skill.name === 'React.js');
    expect(react?.transfer?.from.name).toBe('Vue.js');
    expect(react?.transfer?.discount).toBeGreaterThan(0);
  });

  it('credits the parent skill most, e.g. JavaScript when learning TypeScript', () => {
    const p = profile({
      skills: [
        { skillId: 7, level: 3 },
        { skillId: 10, level: 3 },
      ],
    });
    const ts = analyzeGaps(p, ctx).gaps.find((g) => g.skill.name === 'TypeScript');
    expect(ts?.transfer).toMatchObject({ from: { name: 'JavaScript' }, discount: 0.3 });
  });

  it('ignores weak prior knowledge for transfer', () => {
    const p = profile({ skills: [{ skillId: 10, level: 2 }] });
    const react = analyzeGaps(p, ctx).gaps.find((g) => g.skill.name === 'React.js');
    expect(react?.transfer).toBeUndefined();
  });

  it('applies manual additions and removals', () => {
    const p = profile({ overrides: { added: [13], removed: [14, 92] } });
    const result = names(analyzeGaps(p, ctx).gaps);
    expect(result).toContain('Docker');
    expect(result).not.toContain('PostgreSQL');
    expect(result).not.toContain('SQL');
  });

  it('supports stack goals with a default target level', () => {
    const p = profile({ goal: { kind: 'stack', skillIds: [75] } });
    expect(analyzeGaps(p, ctx).gaps).toMatchObject([
      { skill: { name: 'Python' }, targetLevel: 3, reason: 'goal' },
    ]);
  });

  it('rejects unknown roles', () => {
    expect(() => analyzeGaps(profile({ goal: { kind: 'role', roleId: 'nope' } }), ctx)).toThrow(
      UnknownRoleError,
    );
  });
});
