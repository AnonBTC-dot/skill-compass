import { z } from 'zod';

import type { LearnerRecord } from '../../application/ports.js';

/** Storage shape of a learner record. Rows are parsed on read, so corrupt data fails loudly. */
const Level = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
const LevelOrZero = z.union([z.literal(0), Level]);
const SkillId = z.number().int().positive();

const Goal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('role'), roleId: z.string() }),
  z.object({ kind: z.literal('stack'), skillIds: z.array(SkillId).readonly() }),
  z.object({
    kind: z.literal('project'),
    description: z.string(),
    skillIds: z.array(SkillId).readonly(),
  }),
]);

const Profile = z.object({
  id: z.string(),
  name: z.string(),
  experienceYears: z.number().nonnegative(),
  skills: z.array(z.object({ skillId: SkillId, level: Level })).readonly(),
  goal: Goal,
  overrides: z.object({
    added: z.array(SkillId).readonly(),
    removed: z.array(SkillId).readonly(),
  }),
  minutesPerDay: z.number().int().nonnegative(),
});

const Step = z.object({
  id: z.string(),
  skillId: SkillId,
  skillName: z.string(),
  fromLevel: LevelOrZero,
  toLevel: Level,
  estimatedHours: z.number().nonnegative(),
  reason: z.enum(['goal', 'prerequisite', 'added']),
  dependsOn: z.array(SkillId).readonly(),
  transferFrom: z.string().exactOptional(),
  status: z.enum(['todo', 'in_progress', 'done', 'skipped']),
  topicsDone: z.array(z.string()).readonly().exactOptional(),
});

export const LearnerRecordSchema = z.object({
  profile: Profile,
  path: z.object({ steps: z.array(Step).readonly(), totalHours: z.number().nonnegative() }),
  updatedAt: z.iso.datetime(),
}) satisfies z.ZodType<LearnerRecord>;
