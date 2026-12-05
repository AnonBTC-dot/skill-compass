import type { LearningPath, Step } from './learning-path.js';
import type { Level } from './profile.js';
import type { Skill, SkillGraph } from './skill-graph.js';

/**
 * Deterministic counterparts of the agent features. They are the fallback when the LLM
 * fails, so they must always produce a useful, honest answer from the plan alone.
 */

export interface DetectedSkill {
  readonly skill: Skill;
  readonly level: Level;
  readonly why: string;
}

/** Common ways people write skills that differ from the graph's names. */
const ALIASES: Readonly<Record<string, string>> = {
  node: 'Node.js',
  nodejs: 'Node.js',
  express: 'Express.js',
  nestjs: 'Nest.js',
  nextjs: 'Next.js',
  react: 'React.js',
  reactjs: 'React.js',
  vue: 'Vue.js',
  ts: 'TypeScript',
  js: 'JavaScript',
  postgres: 'PostgreSQL',
  k8s: 'Kubernetes',
  go: 'Golang',
  gcp: 'Google Cloud',
  'ci/cd': 'GitHub Actions',
  llm: 'AI Engineering',
  rest: 'REST API',
  restful: 'REST API',
  tailwindcss: 'Tailwind',
};

const SENIOR = /\b(senior|lead|expert|advanced|strong|deep)\b/i;

/** Finds skills from the graph mentioned in free text such as a job posting. */
export function detectSkills(text: string, graph: SkillGraph): DetectedSkill[] {
  const lower = ` ${text.toLowerCase()} `;
  const found = new Map<number, DetectedSkill>();
  const level: Level = SENIOR.test(text) ? 4 : 3;
  const add = (skill: Skill | undefined, term: string): void => {
    if (skill === undefined || found.has(skill.id)) return;
    found.set(skill.id, { skill, level, why: `The text mentions "${term}".` });
  };
  for (const skill of graph.all()) {
    if (mentions(lower, skill.name.toLowerCase())) add(skill, skill.name);
  }
  for (const [alias, name] of Object.entries(ALIASES)) {
    if (mentions(lower, alias)) add(graph.findByName(name), alias);
  }
  return [...found.values()];
}

function mentions(haystack: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9+#])${escaped}($|[^a-z0-9+#])`).test(haystack);
}

export interface StepAdvice {
  readonly stepId: string;
  readonly why: string;
  readonly useWhatYouKnow: string;
  readonly practiceTask: string;
  readonly canSkip: boolean;
}

/** Explains a step from the plan's own data: why it is there and how to practise it. */
export function adviseStep(step: Step, path: LearningPath, graph: SkillGraph): StepAdvice {
  const dependents = path.steps
    .filter((s) => s.dependsOn.includes(step.skillId))
    .map((s) => s.skillName);
  const builders =
    dependents.length === 1
      ? `${list(dependents)} builds`
      : `${list(dependents) || 'later steps'} build`;
  const why =
    step.reason === 'prerequisite'
      ? `${step.skillName} comes first because ${builders} on it.`
      : step.reason === 'added'
        ? `You added ${step.skillName} to your goal.`
        : `Your goal needs ${step.skillName} at level ${String(step.toLevel)}.`;
  const useWhatYouKnow = step.transferFrom
    ? `You know ${step.transferFrom}: focus on what differs, skim what is the same.`
    : step.fromLevel > 0
      ? `You are at level ${String(step.fromLevel)}: skip the basics and start with the parts you have not used.`
      : 'Start with the official getting-started guide, then build something small.';
  return {
    stepId: step.id,
    why,
    useWhatYouKnow,
    practiceTask: practiceTask(step, graph),
    canSkip: step.transferFrom !== undefined && step.toLevel <= 2,
  };
}

/** A practice task sized to the target level, set in the parent skill's context. */
export function practiceTask(step: Step, graph: SkillGraph): string {
  const parentId = graph.get(step.skillId)?.parentId ?? null;
  const parent = parentId === null ? undefined : graph.get(parentId);
  const context = parent === undefined ? '' : ` using ${parent.name}`;
  if (step.toLevel <= 2) return `Follow a tutorial and rebuild its example from memory${context}.`;
  if (step.toLevel === 3)
    return `Build a small project with ${step.skillName}${context} and write tests for it.`;
  return `Ship a production-style feature with ${step.skillName}: error handling, tests and docs, then review it against best practices.`;
}

export type ReorderCheck =
  | { readonly allowed: true; readonly order: readonly string[] }
  | { readonly allowed: false; readonly reason: string };

/** Checks moving one step before another against the prerequisite rules of the graph. */
export function checkMoveBefore(
  path: LearningPath,
  stepId: string,
  beforeStepId: string,
): ReorderCheck {
  const step = path.steps.find((s) => s.id === stepId);
  const target = path.steps.find((s) => s.id === beforeStepId);
  if (step === undefined || target === undefined) {
    return { allowed: false, reason: 'Both steps must be in your path.' };
  }
  if (stepId === beforeStepId) return { allowed: false, reason: 'That is the same step.' };

  const without = path.steps.filter((s) => s.id !== stepId);
  const index = without.findIndex((s) => s.id === beforeStepId);
  const reordered = [...without.slice(0, index), step, ...without.slice(index)];

  const seen = new Set<number>();
  for (const s of reordered) {
    const missing = s.dependsOn.find((d) => !seen.has(d) && reordered.some((r) => r.skillId === d));
    if (missing !== undefined) {
      const prerequisite =
        path.steps.find((p) => p.skillId === missing)?.skillName ?? 'a prerequisite';
      return {
        allowed: false,
        reason: `${s.skillName} builds on ${prerequisite}, so ${prerequisite} has to come first.`,
      };
    }
    seen.add(s.skillId);
  }
  return { allowed: true, order: reordered.map((s) => s.id) };
}

function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`;
}
