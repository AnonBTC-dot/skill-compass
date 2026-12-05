import type { LearningPath, Step, StepStatus } from './learning-path.js';
import { withTotals } from './learning-path.js';

export class StepNotFoundError extends Error {
  override readonly name = 'StepNotFoundError';
  constructor(readonly stepId: string) {
    super(`Step "${stepId}" is not in the learning path`);
  }
}

export interface ProgressSummary {
  readonly completedSteps: number;
  readonly totalSteps: number;
  readonly percent: number;
  readonly hoursDone: number;
  readonly hoursRemaining: number;
  /** Learning days left at the profile's daily budget. */
  readonly etaDays: number;
  readonly next: Step | undefined;
}

const FINISHED: ReadonlySet<StepStatus> = new Set(['done', 'skipped']);

export function isFinished(step: Step): boolean {
  return FINISHED.has(step.status);
}

export function setStepStatus(
  path: LearningPath,
  stepId: string,
  status: StepStatus,
): LearningPath {
  if (!path.steps.some((s) => s.id === stepId)) throw new StepNotFoundError(stepId);
  return withTotals(path.steps.map((s) => (s.id === stepId ? { ...s, status } : s)));
}

/** Ticks or unticks a study topic of a step. */
export function setTopicDone(
  path: LearningPath,
  stepId: string,
  topic: string,
  done: boolean,
): LearningPath {
  if (!path.steps.some((s) => s.id === stepId)) throw new StepNotFoundError(stepId);
  return withTotals(
    path.steps.map((s) => {
      if (s.id !== stepId) return s;
      const others = (s.topicsDone ?? []).filter((t) => t !== topic);
      return { ...s, topicsDone: done ? [...others, topic] : others };
    }),
  );
}

/** The step in progress, or else the first open step whose prerequisites are all finished. */
export function nextStep(path: LearningPath): Step | undefined {
  const finishedSkills = new Set(path.steps.filter(isFinished).map((s) => s.skillId));
  return (
    path.steps.find((s) => s.status === 'in_progress') ??
    path.steps.find((s) => !isFinished(s) && s.dependsOn.every((d) => finishedSkills.has(d))) ??
    path.steps.find((s) => !isFinished(s))
  );
}

export function summarize(path: LearningPath, minutesPerDay: number): ProgressSummary {
  const finished = path.steps.filter(isFinished);
  const hoursDone = sum(finished.map((s) => s.estimatedHours));
  const hoursRemaining = Math.max(0, path.totalHours - hoursDone);
  const totalSteps = path.steps.length;
  return {
    completedSteps: finished.length,
    totalSteps,
    percent: totalSteps === 0 ? 100 : Math.round((finished.length / totalSteps) * 100),
    hoursDone,
    hoursRemaining,
    etaDays: minutesPerDay > 0 ? Math.ceil((hoursRemaining * 60) / minutesPerDay) : 0,
    next: nextStep(path),
  };
}

export interface ReplanResult {
  readonly path: LearningPath;
  readonly kept: readonly string[];
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/**
 * Applies a new plan (after a goal or gap change) without losing progress: steps for the
 * same skill keep their status, new steps are added, and steps no longer needed are reported.
 * Finished steps that dropped out of the plan stay at the top so the history is not lost.
 */
export function replan(previous: LearningPath, next: LearningPath): ReplanResult {
  const before = new Map(previous.steps.map((s) => [s.skillId, s]));
  const afterIds = new Set(next.steps.map((s) => s.skillId));
  const steps = next.steps.map((s) => {
    const old = before.get(s.skillId);
    return old === undefined
      ? s
      : { ...s, status: old.status, ...(old.topicsDone && { topicsDone: old.topicsDone }) };
  });
  const droppedButFinished = previous.steps.filter(
    (s) => !afterIds.has(s.skillId) && isFinished(s),
  );
  return {
    path: withTotals([...droppedButFinished, ...steps]),
    kept: next.steps.filter((s) => before.has(s.skillId)).map((s) => s.skillName),
    added: next.steps.filter((s) => !before.has(s.skillId)).map((s) => s.skillName),
    removed: previous.steps
      .filter((s) => !afterIds.has(s.skillId) && !isFinished(s))
      .map((s) => s.skillName),
  };
}

function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
