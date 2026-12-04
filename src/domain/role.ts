import type { Level } from './profile.js';
import type { SkillId } from './skill-graph.js';

export interface RoleRequirement {
  readonly skillId: SkillId;
  readonly level: Level;
}

/** A target role and the proficiency it needs in each skill. */
export interface Role {
  readonly id: string;
  readonly title: string;
  readonly requirements: readonly RoleRequirement[];
}
