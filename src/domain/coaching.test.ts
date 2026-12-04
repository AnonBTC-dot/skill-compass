import { describe, expect, it } from 'vitest';

import { ctx, graph, profile } from '../../test/fixtures/domain.js';
import { adviseStep, checkMoveBefore, detectSkills } from './coaching.js';
import { analyzeGaps } from './gap-analysis.js';
import { buildLearningPath, stepId } from './learning-path.js';

const path = buildLearningPath(analyzeGaps(profile(), ctx), graph, 0);

describe('detectSkills', () => {
  it('finds skill names and common aliases in free text', () => {
    const found = detectSkills(
      'We need a Senior engineer: React, node and Postgres. Docker is a plus.',
      graph,
    );
    expect(found.map((f) => f.skill.name).sort()).toEqual([
      'Docker',
      'Node.js',
      'PostgreSQL',
      'React.js',
    ]);
    expect(found.every((f) => f.level === 4)).toBe(true);
  });

  it('does not match words inside other words', () => {
    expect(detectSkills('We use SQLAlchemy and nodemon', graph)).toEqual([]);
  });
});

describe('adviseStep', () => {
  it('explains prerequisites by the steps that build on them', () => {
    const js = path.steps.find((s) => s.skillName === 'JavaScript');
    expect(js && adviseStep(js, path, graph).why).toMatch(
      /comes first because .*Node\.js.* builds? on it\./,
    );
  });

  it('points to transferable knowledge', () => {
    const p = buildLearningPath(
      analyzeGaps(profile({ skills: [{ skillId: 10, level: 4 }] }), ctx),
      graph,
      0,
    );
    const react = p.steps.find((s) => s.skillName === 'React.js');
    expect(react && adviseStep(react, p, graph).useWhatYouKnow).toMatch(/You know Vue\.js/);
  });
});

describe('checkMoveBefore', () => {
  it('allows a move that keeps prerequisites first', () => {
    const result = checkMoveBefore(path, stepId(92), stepId(7));
    expect(result.allowed).toBe(true);
    if (result.allowed) expect(result.order[0]).toBe(stepId(92));
  });

  it('rejects a move that puts a skill before its prerequisite', () => {
    const result = checkMoveBefore(path, stepId(113), stepId(7));
    expect(result).toMatchObject({ allowed: false });
    if (!result.allowed) expect(result.reason).toMatch(/Next\.js builds on (Node\.js|JavaScript)/);
  });

  it('rejects unknown or identical steps', () => {
    expect(checkMoveBefore(path, 'nope', stepId(7)).allowed).toBe(false);
    expect(checkMoveBefore(path, stepId(7), stepId(7)).allowed).toBe(false);
  });
});
