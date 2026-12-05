import { z } from 'zod';

export const LevelSchema = z
  .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
  .describe('1 = heard of it, 3 = productive on my own, 5 = could teach it');

export const SkillRefSchema = z
  .union([z.number().int().positive(), z.string().trim().min(1)])
  .describe('Skill id or name from the skill graph, e.g. 33 or "Node.js"');

export const GoalInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('role'), roleId: z.string().min(1) }),
  z.object({ kind: z.literal('stack'), skills: z.array(SkillRefSchema).min(1) }),
  z.object({
    kind: z.literal('project'),
    description: z.string().min(1).max(2000),
    skills: z.array(SkillRefSchema).min(1),
  }),
]);

const SkillLevelInput = z.object({ skill: SkillRefSchema, level: LevelSchema });

export const ProfileInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  experienceYears: z.number().min(0).max(60),
  skills: z.array(SkillLevelInput).max(100),
  goal: GoalInputSchema,
  minutesPerDay: z.number().int().min(5).max(600).exactOptional(),
});

export const ProfileChangesSchema = z.object({
  name: z.string().trim().min(1).max(100).exactOptional(),
  experienceYears: z.number().min(0).max(60).exactOptional(),
  skills: z.array(SkillLevelInput).max(100).exactOptional(),
  goal: GoalInputSchema.exactOptional(),
  minutesPerDay: z.number().int().min(5).max(600).exactOptional(),
  overrides: z
    .object({ added: z.array(SkillRefSchema), removed: z.array(SkillRefSchema) })
    .exactOptional(),
});

const SkillDto = z.object({ id: z.number(), name: z.string() });

export const StepStatusSchema = z.enum(['todo', 'in_progress', 'done', 'skipped']);

export const StepDto = z.object({
  id: z.string(),
  skillId: z.number(),
  skillName: z.string(),
  fromLevel: z.number(),
  toLevel: z.number(),
  estimatedHours: z.number(),
  reason: z.enum(['goal', 'prerequisite', 'added']),
  dependsOn: z.array(z.number()).readonly(),
  transferFrom: z.string().exactOptional(),
  status: StepStatusSchema,
  topicsDone: z.array(z.string()).readonly().exactOptional(),
});

export const TopicDoneSchema = z.object({
  topic: z.string().min(1).max(200),
  done: z.boolean(),
});

export const ProgressDto = z.object({
  completedSteps: z.number(),
  totalSteps: z.number(),
  percent: z.number(),
  hoursDone: z.number(),
  hoursRemaining: z.number(),
  etaDays: z.number(),
  next: StepDto.nullable(),
});

export const GoalDto = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('role'), roleId: z.string(), title: z.string() }),
  z.object({ kind: z.literal('stack'), skills: z.array(SkillDto) }),
  z.object({ kind: z.literal('project'), description: z.string(), skills: z.array(SkillDto) }),
]);

export const LearnerDto = z.object({
  id: z.string(),
  name: z.string(),
  experienceYears: z.number(),
  minutesPerDay: z.number(),
  skills: z.array(z.object({ id: z.number(), name: z.string(), level: z.number() })),
  goal: GoalDto,
  overrides: z.object({ added: z.array(SkillDto), removed: z.array(SkillDto) }),
  path: z.object({ totalHours: z.number(), steps: z.array(StepDto).readonly() }),
  progress: ProgressDto,
});

export const PathChangeDto = z.object({
  kept: z.array(z.string()).readonly(),
  added: z.array(z.string()).readonly(),
  removed: z.array(z.string()).readonly(),
});

export const GapsDto = z.object({
  gaps: z.array(
    z.object({
      skill: SkillDto,
      currentLevel: z.number(),
      targetLevel: z.number(),
      reason: z.enum(['goal', 'prerequisite', 'added']),
      transfer: z.object({ from: SkillDto, discount: z.number() }).exactOptional(),
    }),
  ),
  alreadyCovered: z.array(z.object({ skill: SkillDto, level: z.number() })),
});

export const ErrorDto = z.object({ error: z.string(), message: z.string() });

export const IdParams = z.object({ id: z.string().min(1) });
