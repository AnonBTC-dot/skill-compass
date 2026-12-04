import type { z } from 'zod';

import type { LearnerView } from '../application/learner-service.js';
import type { GapAnalysis, GapContext } from '../domain/gap-analysis.js';
import type { Goal } from '../domain/profile.js';
import type { SkillId } from '../domain/skill-graph.js';
import type { GapsDto, LearnerDto } from './schemas.js';

/** Maps domain views to API responses, adding skill names so clients don't need the graph. */
export function presentLearner(view: LearnerView, catalog: GapContext): z.infer<typeof LearnerDto> {
  const skill = (id: SkillId) => ({ id, name: catalog.graph.get(id)?.name ?? `#${String(id)}` });
  const { profile, path, progress } = view;
  return {
    id: profile.id,
    name: profile.name,
    experienceYears: profile.experienceYears,
    minutesPerDay: profile.minutesPerDay,
    skills: profile.skills.map((s) => ({ ...skill(s.skillId), level: s.level })),
    goal: presentGoal(profile.goal, catalog, skill),
    overrides: {
      added: profile.overrides.added.map(skill),
      removed: profile.overrides.removed.map(skill),
    },
    path,
    progress: { ...progress, next: progress.next ?? null },
  };
}

export function presentGaps(analysis: GapAnalysis): z.infer<typeof GapsDto> {
  const skill = (s: { id: number; name: string }) => ({ id: s.id, name: s.name });
  return {
    gaps: analysis.gaps.map((g) => ({
      skill: skill(g.skill),
      currentLevel: g.currentLevel,
      targetLevel: g.targetLevel,
      reason: g.reason,
      ...(g.transfer && {
        transfer: { from: skill(g.transfer.from), discount: g.transfer.discount },
      }),
    })),
    alreadyCovered: analysis.alreadyCovered.map((c) => ({ skill: skill(c.skill), level: c.level })),
  };
}

function presentGoal(
  goal: Goal,
  catalog: GapContext,
  skill: (id: SkillId) => { id: number; name: string },
): z.infer<typeof LearnerDto>['goal'] {
  switch (goal.kind) {
    case 'role':
      return {
        kind: 'role',
        roleId: goal.roleId,
        title: catalog.roles.get(goal.roleId)?.title ?? goal.roleId,
      };
    case 'stack':
      return { kind: 'stack', skills: goal.skillIds.map(skill) };
    case 'project':
      return { kind: 'project', description: goal.description, skills: goal.skillIds.map(skill) };
  }
}
