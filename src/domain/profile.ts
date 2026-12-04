import type { SkillId } from './skill-graph.js';

/** Self-assessed proficiency: 1 = heard of it, 3 = productive on my own, 5 = could teach it. */
export type Level = 1 | 2 | 3 | 4 | 5;

export interface SkillLevel {
  readonly skillId: SkillId;
  readonly level: Level;
}

export type Goal =
  | { readonly kind: 'role'; readonly roleId: string }
  | { readonly kind: 'stack'; readonly skillIds: readonly SkillId[] }
  | {
      readonly kind: 'project';
      readonly description: string;
      readonly skillIds: readonly SkillId[];
    };

/** Manual edits to the gap analysis: skills the user wants to add to or drop from the goal. */
export interface GapOverrides {
  readonly added: readonly SkillId[];
  readonly removed: readonly SkillId[];
}

export interface Profile {
  readonly id: string;
  readonly name: string;
  readonly experienceYears: number;
  readonly skills: readonly SkillLevel[];
  readonly goal: Goal;
  readonly overrides: GapOverrides;
  /** Daily learning budget, used for ETAs and the short-session mode. */
  readonly minutesPerDay: number;
}

export const NO_OVERRIDES: GapOverrides = { added: [], removed: [] };

export function levelOf(profile: Pick<Profile, 'skills'>, skillId: SkillId): Level | 0 {
  return profile.skills.find((s) => s.skillId === skillId)?.level ?? 0;
}
