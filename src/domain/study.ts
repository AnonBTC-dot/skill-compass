import { practiceTask } from './coaching.js';
import type { Step } from './learning-path.js';
import type { Level } from './profile.js';
import type { SkillGraph, SkillId } from './skill-graph.js';

/** What to study for one skill: its official docs and topics ordered from basic to advanced. */
export interface StudyGuide {
  readonly docsUrl: string;
  readonly topics: readonly string[];
}

export type StudyGuides = ReadonlyMap<SkillId, StudyGuide>;

export interface StudyTopic {
  readonly title: string;
  /** The level this topic belongs to, 1-5. */
  readonly level: Level;
  readonly done: boolean;
}

export interface StudyPlan {
  readonly stepId: string;
  readonly skillName: string;
  readonly fromLevel: Level | 0;
  readonly toLevel: Level;
  readonly docsUrl?: string;
  readonly topics: readonly StudyTopic[];
  readonly project: string;
}

const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];

/** Spreads an ordered topic list over the five levels: topic i of n belongs to this level. */
export function topicLevel(index: number, count: number): Level {
  return LEVELS.find((level) => index < Math.ceil((count * level) / 5)) ?? 5;
}

/** Topics for skills the guides do not cover yet, so every step still says what to study. */
function genericTopics(skill: string): readonly string[] {
  return [
    `What ${skill} is and when to use it`,
    `Install ${skill} and run the getting-started example`,
    `Core concepts of ${skill}`,
    `Common patterns and idioms in ${skill}`,
    `Testing and debugging with ${skill}`,
    `${skill} in a real project: structure and configuration`,
    `Performance and security in ${skill}`,
    `Advanced ${skill}: internals and trade-offs`,
  ];
}

/** The topics to cover to go from the step's current level to its target level. */
export function studyPlan(step: Step, guide: StudyGuide | undefined, graph: SkillGraph): StudyPlan {
  const all = guide?.topics ?? genericTopics(step.skillName);
  const done = new Set(step.topicsDone ?? []);
  const topics = all
    .map((title, i) => ({ title, level: topicLevel(i, all.length), done: done.has(title) }))
    .filter((t) => t.level > step.fromLevel && t.level <= step.toLevel);
  return {
    stepId: step.id,
    skillName: step.skillName,
    fromLevel: step.fromLevel,
    toLevel: step.toLevel,
    ...(guide && { docsUrl: guide.docsUrl }),
    topics,
    project: practiceTask(step, graph),
  };
}
