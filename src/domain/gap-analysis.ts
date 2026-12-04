import { levelOf, type Goal, type Level, type Profile } from './profile.js';
import type { Role } from './role.js';
import type { Skill, SkillGraph, SkillId } from './skill-graph.js';

/** Why a skill is on the list: the goal asks for it, a goal skill builds on it, or the user added it. */
export type GapReason = 'goal' | 'prerequisite' | 'added';

/** Prior knowledge that makes a gap cheaper to close, e.g. knowing Vue.js when learning React.js. */
export interface Transfer {
  readonly from: Skill;
  readonly discount: number;
}

export interface Gap {
  readonly skill: Skill;
  readonly currentLevel: Level | 0;
  readonly targetLevel: Level;
  readonly reason: GapReason;
  readonly transfer?: Transfer;
}

export interface GapAnalysis {
  readonly gaps: readonly Gap[];
  /** Goal skills the user already masters, shown so they know what they can skip. */
  readonly alreadyCovered: readonly { readonly skill: Skill; readonly level: Level }[];
}

export interface GapContext {
  readonly graph: SkillGraph;
  readonly roles: ReadonlyMap<string, Role>;
  /** Groups of skills that share concepts; knowing one makes the others cheaper to learn. */
  readonly families: readonly (readonly SkillId[])[];
}

export const DEFAULT_TARGET_LEVEL: Level = 3;
/** Parents in the skill graph are prerequisites, but only to a working level. */
export const PREREQUISITE_LEVEL: Level = 2;

/** Knowing the parent (JavaScript for TypeScript, SQL for PostgreSQL) transfers the most. */
const PARENT_DISCOUNT = 0.5;
const SIBLING_DISCOUNT = 0.3;
const FAMILY_DISCOUNT = 0.4;
const TRANSFER_MIN_LEVEL = 3;

export class UnknownRoleError extends Error {
  override readonly name = 'UnknownRoleError';
  constructor(readonly roleId: string) {
    super(`Unknown role "${roleId}"`);
  }
}

/** Skill ids the goal asks for, with the level each one needs. */
export function goalRequirements(
  goal: Goal,
  roles: ReadonlyMap<string, Role>,
): Map<SkillId, Level> {
  switch (goal.kind) {
    case 'role': {
      const role = roles.get(goal.roleId);
      if (role === undefined) throw new UnknownRoleError(goal.roleId);
      return new Map(role.requirements.map((r) => [r.skillId, r.level]));
    }
    case 'stack':
    case 'project':
      return new Map(goal.skillIds.map((id) => [id, DEFAULT_TARGET_LEVEL]));
  }
}

/**
 * Lists the skills missing for the profile's goal, starting from the skill graph:
 * goal skills, their ancestors as prerequisites, and the user's manual additions,
 * minus removals and anything already at the target level.
 */
export function analyzeGaps(profile: Profile, ctx: GapContext): GapAnalysis {
  const required = new Map<SkillId, { level: Level; reason: GapReason }>();
  const require = (id: SkillId, level: Level, reason: GapReason): void => {
    const existing = required.get(id);
    if (existing === undefined || existing.level < level) {
      required.set(id, { level, reason: existing?.reason === 'goal' ? 'goal' : reason });
    }
  };

  for (const [id, level] of goalRequirements(profile.goal, ctx.roles)) require(id, level, 'goal');
  for (const id of profile.overrides.added) require(id, DEFAULT_TARGET_LEVEL, 'added');
  for (const id of profile.overrides.removed) required.delete(id);

  for (const [id, { level }] of [...required]) {
    for (const ancestor of ctx.graph.ancestorsOf(id)) {
      if (profile.overrides.removed.includes(ancestor.id)) continue;
      require(ancestor.id, minLevel(level, PREREQUISITE_LEVEL), 'prerequisite');
    }
  }

  const gaps: Gap[] = [];
  const alreadyCovered: { skill: Skill; level: Level }[] = [];
  for (const [id, { level: targetLevel, reason }] of required) {
    const skill = ctx.graph.get(id);
    if (skill === undefined) continue;
    const currentLevel = levelOf(profile, id);
    if (currentLevel >= targetLevel) {
      if (reason !== 'prerequisite' && currentLevel !== 0) {
        alreadyCovered.push({ skill, level: currentLevel });
      }
      continue;
    }
    const transfer = findTransfer(skill, profile, ctx);
    gaps.push({ skill, currentLevel, targetLevel, reason, ...(transfer && { transfer }) });
  }
  return { gaps, alreadyCovered };
}

/** The strongest prior skill that is the target's parent, or shares a parent or a family with it. */
export function findTransfer(
  target: Skill,
  profile: Profile,
  ctx: GapContext,
): Transfer | undefined {
  let best: Transfer | undefined;
  for (const known of profile.skills) {
    if (known.skillId === target.id || known.level < TRANSFER_MIN_LEVEL) continue;
    const from = ctx.graph.get(known.skillId);
    if (from === undefined) continue;
    const sameFamily = ctx.families.some((f) => f.includes(target.id) && f.includes(from.id));
    const siblings = from.parentId !== null && from.parentId === target.parentId;
    const isParent = target.parentId === from.id;
    const base = isParent
      ? PARENT_DISCOUNT
      : sameFamily
        ? FAMILY_DISCOUNT
        : siblings
          ? SIBLING_DISCOUNT
          : 0;
    if (base === 0) continue;
    const discount = round2(base * (known.level / 5) + (known.level === 5 ? 0.1 : 0));
    if (best === undefined || discount > best.discount) best = { from, discount };
  }
  return best;
}

function minLevel(a: Level, b: Level): Level {
  return a < b ? a : b;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
