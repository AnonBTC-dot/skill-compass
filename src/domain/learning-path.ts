import type { Gap, GapAnalysis, GapReason } from './gap-analysis.js';
import type { Level } from './profile.js';
import type { SkillGraph, SkillId } from './skill-graph.js';

export type StepStatus = 'todo' | 'in_progress' | 'done' | 'skipped';

export interface Step {
  readonly id: string;
  readonly skillId: SkillId;
  readonly skillName: string;
  readonly fromLevel: Level | 0;
  readonly toLevel: Level;
  readonly estimatedHours: number;
  readonly reason: GapReason;
  /** Skill ids whose steps should come first (ancestors in the skill graph). */
  readonly dependsOn: readonly SkillId[];
  readonly transferFrom?: string;
  readonly status: StepStatus;
  /** Study topics the learner has ticked off for this step. */
  readonly topicsDone?: readonly string[];
}

export interface LearningPath {
  readonly steps: readonly Step[];
  readonly totalHours: number;
}

/** Hours to go from level n-1 to level n, before discounts. Index 0 is unused. */
const HOURS_TO_REACH_LEVEL = [0, 4, 8, 14, 24, 40] as const;

/** Experienced developers learn new tools faster; capped so estimates stay honest. */
export function experienceFactor(years: number): number {
  if (years >= 8) return 0.75;
  if (years >= 4) return 0.85;
  if (years >= 1) return 0.95;
  return 1;
}

export function estimateHours(gap: Gap, experienceYears: number): number {
  let hours = 0;
  for (let level = gap.currentLevel + 1; level <= gap.targetLevel; level++) {
    hours += HOURS_TO_REACH_LEVEL[level] ?? 0;
  }
  const discount = gap.transfer?.discount ?? 0;
  return roundHalf(hours * (1 - discount) * experienceFactor(experienceYears));
}

/**
 * Orders the gaps so every prerequisite comes before the skills that build on it,
 * keeping the goal's own order otherwise, and estimates each step.
 */
export function buildLearningPath(
  analysis: GapAnalysis,
  graph: SkillGraph,
  experienceYears: number,
): LearningPath {
  const gapIds = new Set(analysis.gaps.map((g) => g.skill.id));
  const ordered = topologicalOrder(analysis.gaps, graph);
  const steps = ordered.map((gap): Step => {
    const dependsOn = graph
      .ancestorsOf(gap.skill.id)
      .map((a) => a.id)
      .filter((id) => gapIds.has(id));
    return {
      id: stepId(gap.skill.id),
      skillId: gap.skill.id,
      skillName: gap.skill.name,
      fromLevel: gap.currentLevel,
      toLevel: gap.targetLevel,
      estimatedHours: estimateHours(gap, experienceYears),
      reason: gap.reason,
      dependsOn,
      ...(gap.transfer && { transferFrom: gap.transfer.from.name }),
      status: 'todo',
    };
  });
  return withTotals(steps);
}

export function stepId(skillId: SkillId): string {
  return `skill-${String(skillId)}`;
}

export function withTotals(steps: readonly Step[]): LearningPath {
  const totalHours = roundHalf(steps.reduce((sum, s) => sum + s.estimatedHours, 0));
  return { steps, totalHours };
}

function topologicalOrder(gaps: readonly Gap[], graph: SkillGraph): Gap[] {
  const byId = new Map(gaps.map((g) => [g.skill.id, g]));
  const visited = new Set<SkillId>();
  const result: Gap[] = [];
  const visit = (gap: Gap): void => {
    if (visited.has(gap.skill.id)) return;
    visited.add(gap.skill.id);
    for (const ancestor of [...graph.ancestorsOf(gap.skill.id)].reverse()) {
      const dep = byId.get(ancestor.id);
      if (dep !== undefined) visit(dep);
    }
    result.push(gap);
  };
  gaps.forEach(visit);
  return result;
}

function roundHalf(n: number): number {
  return Math.round(n * 2) / 2;
}
