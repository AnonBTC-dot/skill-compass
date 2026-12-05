import { randomUUID } from 'node:crypto';

import type { ExportInput } from '../domain/export.js';
import { analyzeGaps, type GapAnalysis } from '../domain/gap-analysis.js';
import { buildLearningPath, type LearningPath, type StepStatus } from '../domain/learning-path.js';
import {
  NO_OVERRIDES,
  type GapOverrides,
  type Goal,
  type Level,
  type Profile,
  type SkillLevel,
} from '../domain/profile.js';
import {
  replan,
  setStepStatus,
  setTopicDone,
  StepNotFoundError,
  summarize,
  type ProgressSummary,
} from '../domain/progress.js';
import type { SkillId } from '../domain/skill-graph.js';
import { studyPlan, type StudyPlan } from '../domain/study.js';
import type { Catalog } from './catalog.js';
import { InvalidInputError, NotFoundError } from './errors.js';
import type { LearnerRecord, LearnerRepository } from './ports.js';

/** A skill referenced by id or by name, as users and LLMs naturally write it. */
export type SkillRef = SkillId | string;

export type GoalInput =
  | { readonly kind: 'role'; readonly roleId: string }
  | { readonly kind: 'stack'; readonly skills: readonly SkillRef[] }
  | {
      readonly kind: 'project';
      readonly description: string;
      readonly skills: readonly SkillRef[];
    };

export interface ProfileInput {
  readonly name: string;
  readonly experienceYears: number;
  readonly skills: readonly { readonly skill: SkillRef; readonly level: Level }[];
  readonly goal: GoalInput;
  readonly minutesPerDay?: number;
}

export interface ProfileChanges {
  readonly name?: string;
  readonly experienceYears?: number;
  readonly skills?: ProfileInput['skills'];
  readonly goal?: GoalInput;
  readonly minutesPerDay?: number;
  readonly overrides?: {
    readonly added: readonly SkillRef[];
    readonly removed: readonly SkillRef[];
  };
}

export interface LearnerView {
  readonly profile: Profile;
  readonly path: LearningPath;
  readonly progress: ProgressSummary;
}

export interface PathChange {
  readonly kept: readonly string[];
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

export interface LearnerServiceDeps {
  readonly repository: LearnerRepository;
  readonly catalog: Catalog;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

const DEFAULT_MINUTES_PER_DAY = 30;

/** Use cases for the five core capabilities, on top of the pure domain. */
export class LearnerService {
  readonly #repo: LearnerRepository;
  readonly #catalog: Catalog;
  readonly #now: () => Date;
  readonly #newId: () => string;

  constructor(deps: LearnerServiceDeps) {
    this.#repo = deps.repository;
    this.#catalog = deps.catalog;
    this.#now = deps.now ?? (() => new Date());
    this.#newId = deps.newId ?? randomUUID;
  }

  get catalog(): Catalog {
    return this.#catalog;
  }

  async create(input: ProfileInput): Promise<LearnerView> {
    const profile: Profile = {
      id: this.#newId(),
      name: input.name,
      experienceYears: input.experienceYears,
      skills: this.#resolveSkillLevels(input.skills),
      goal: this.#resolveGoal(input.goal),
      overrides: NO_OVERRIDES,
      minutesPerDay: input.minutesPerDay ?? DEFAULT_MINUTES_PER_DAY,
    };
    const path = this.#plan(profile);
    return this.#store(profile, path);
  }

  async get(id: string): Promise<LearnerView> {
    const record = await this.#load(id);
    return this.#view(record.profile, record.path);
  }

  async list(): Promise<readonly LearnerView[]> {
    return (await this.#repo.list()).map((r) => this.#view(r.profile, r.path));
  }

  async gaps(id: string): Promise<GapAnalysis> {
    const { profile } = await this.#load(id);
    return analyzeGaps(profile, this.#catalog);
  }

  /** Updates the profile and replans, keeping the status of steps that are still needed. */
  async update(
    id: string,
    changes: ProfileChanges,
  ): Promise<LearnerView & { readonly change: PathChange }> {
    const record = await this.#load(id);
    const current = record.profile;
    const profile: Profile = {
      ...current,
      ...(changes.name !== undefined && { name: changes.name }),
      ...(changes.experienceYears !== undefined && { experienceYears: changes.experienceYears }),
      ...(changes.minutesPerDay !== undefined && { minutesPerDay: changes.minutesPerDay }),
      ...(changes.skills && { skills: this.#resolveSkillLevels(changes.skills) }),
      ...(changes.goal && { goal: this.#resolveGoal(changes.goal) }),
      ...(changes.overrides && { overrides: this.#resolveOverrides(changes.overrides) }),
    };
    const { path, kept, added, removed } = replan(record.path, this.#plan(profile));
    const view = await this.#store(profile, path);
    return { ...view, change: { kept, added, removed } };
  }

  async setStepStatus(id: string, stepId: string, status: StepStatus): Promise<LearnerView> {
    const record = await this.#load(id);
    try {
      return await this.#store(record.profile, setStepStatus(record.path, stepId, status));
    } catch (error) {
      if (error instanceof StepNotFoundError) throw new NotFoundError(error.message);
      throw error;
    }
  }

  /** What to study for one step: topics for its level range, docs link and a project. */
  async studyPlan(id: string, stepId: string): Promise<StudyPlan> {
    const record = await this.#load(id);
    const step = record.path.steps.find((s) => s.id === stepId);
    if (step === undefined) throw new NotFoundError(`Step "${stepId}" not found`);
    return studyPlan(step, this.#catalog.guides.get(step.skillId), this.#catalog.graph);
  }

  /** Ticks or unticks one of the step's study topics. */
  async setTopicDone(
    id: string,
    stepId: string,
    topic: string,
    done: boolean,
  ): Promise<LearnerView> {
    const record = await this.#load(id);
    const step = record.path.steps.find((s) => s.id === stepId);
    if (step === undefined) throw new NotFoundError(`Step "${stepId}" not found`);
    const plan = studyPlan(step, this.#catalog.guides.get(step.skillId), this.#catalog.graph);
    // Unticking is always allowed, so topics left over from an earlier level range can be cleared.
    const known =
      plan.topics.some((t) => t.title === topic) || (!done && step.topicsDone?.includes(topic));
    if (known !== true) throw new InvalidInputError(`"${topic}" is not a topic of this step`);
    return this.#store(record.profile, setTopicDone(record.path, stepId, topic, done));
  }

  /** Everything the Markdown and calendar exports need, in one read. */
  async exportInput(id: string): Promise<ExportInput> {
    const { profile, path } = await this.#load(id);
    const { graph, guides, roles } = this.#catalog;
    const names = (ids: readonly SkillId[]): string =>
      ids.map((s) => graph.get(s)?.name ?? `#${String(s)}`).join(', ');
    const goal =
      profile.goal.kind === 'role'
        ? (roles.get(profile.goal.roleId)?.title ?? profile.goal.roleId)
        : profile.goal.kind === 'stack'
          ? names(profile.goal.skillIds)
          : names(profile.goal.skillIds) || profile.goal.description.slice(0, 60);
    const progress = summarize(path, profile.minutesPerDay);
    return {
      name: profile.name,
      goal,
      minutesPerDay: profile.minutesPerDay,
      progress: {
        percent: progress.percent,
        hoursRemaining: progress.hoursRemaining,
        etaDays: progress.etaDays,
      },
      items: path.steps.map((step) => ({
        step,
        plan: studyPlan(step, guides.get(step.skillId), graph),
      })),
    };
  }

  /** Replaces the order of steps, e.g. after the agent and the user agree on a new order. */
  async reorder(id: string, stepIds: readonly string[]): Promise<LearnerView> {
    const record = await this.#load(id);
    const byId = new Map(record.path.steps.map((s) => [s.id, s]));
    const unique = new Set(stepIds);
    if (
      stepIds.length !== byId.size ||
      unique.size !== byId.size ||
      stepIds.some((s) => !byId.has(s))
    ) {
      throw new InvalidInputError('The new order must list every step exactly once');
    }
    const steps = stepIds.flatMap((s) => byId.get(s) ?? []);
    return this.#store(record.profile, { ...record.path, steps });
  }

  resolveSkill(ref: SkillRef): SkillId {
    const skill =
      typeof ref === 'number' ? this.#catalog.graph.get(ref) : this.#catalog.graph.findByName(ref);
    if (skill === undefined) throw new InvalidInputError(`Unknown skill "${String(ref)}"`);
    return skill.id;
  }

  #plan(profile: Profile): LearningPath {
    return buildLearningPath(
      analyzeGaps(profile, this.#catalog),
      this.#catalog.graph,
      profile.experienceYears,
    );
  }

  async #store(profile: Profile, path: LearningPath): Promise<LearnerView> {
    const record: LearnerRecord = { profile, path, updatedAt: this.#now().toISOString() };
    await this.#repo.save(record);
    return this.#view(profile, path);
  }

  async #load(id: string): Promise<LearnerRecord> {
    const record = await this.#repo.get(id);
    if (record === undefined) throw new NotFoundError(`Learner "${id}" not found`);
    return record;
  }

  #view(profile: Profile, path: LearningPath): LearnerView {
    return { profile, path, progress: summarize(path, profile.minutesPerDay) };
  }

  #resolveSkillLevels(skills: ProfileInput['skills']): SkillLevel[] {
    const byId = new Map<SkillId, SkillLevel>();
    for (const { skill, level } of skills) {
      const skillId = this.resolveSkill(skill);
      byId.set(skillId, { skillId, level });
    }
    return [...byId.values()];
  }

  #resolveGoal(goal: GoalInput): Goal {
    switch (goal.kind) {
      case 'role':
        if (!this.#catalog.roles.has(goal.roleId)) {
          throw new InvalidInputError(`Unknown role "${goal.roleId}"`);
        }
        return goal;
      case 'stack':
        return { kind: 'stack', skillIds: this.#resolveMany(goal.skills) };
      case 'project':
        return {
          kind: 'project',
          description: goal.description,
          skillIds: this.#resolveMany(goal.skills),
        };
    }
  }

  #resolveOverrides(o: NonNullable<ProfileChanges['overrides']>): GapOverrides {
    return { added: this.#resolveMany(o.added), removed: this.#resolveMany(o.removed) };
  }

  #resolveMany(refs: readonly SkillRef[]): SkillId[] {
    return [...new Set(refs.map((r) => this.resolveSkill(r)))];
  }
}
