import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { LearnerService } from '../../application/learner-service.js';
import { planToICalendar, planToMarkdown } from '../../domain/export.js';
import { presentGaps, presentLearner } from '../presenters.js';
import {
  ErrorDto,
  GapsDto,
  IdParams,
  LearnerDto,
  PathChangeDto,
  ProfileChangesSchema,
  ProfileInputSchema,
  ProgressDto,
  StepStatusSchema,
  TopicDoneSchema,
} from '../schemas.js';

export interface LearnerRoutesOptions {
  readonly service: LearnerService;
}

export const learnerRoutes: FastifyPluginAsyncZod<LearnerRoutesOptions> = (app, { service }) => {
  const present = (view: Parameters<typeof presentLearner>[0]) =>
    presentLearner(view, service.catalog);
  const errors = { 400: ErrorDto, 404: ErrorDto };

  app.post(
    '/learners',
    {
      schema: {
        tags: ['profile'],
        summary: 'Create a skill profile and get its gap analysis and learning path',
        body: ProfileInputSchema,
        response: { 201: LearnerDto, ...errors },
      },
    },
    async (request, reply) => {
      const view = await service.create(request.body);
      return reply.code(201).send(present(view));
    },
  );

  app.get(
    '/learners',
    { schema: { tags: ['profile'], response: { 200: z.array(LearnerDto) } } },
    async () => (await service.list()).map(present),
  );

  app.get(
    '/learners/:id',
    {
      schema: {
        tags: ['profile'],
        summary: 'Profile, learning path and progress',
        params: IdParams,
        response: { 200: LearnerDto, ...errors },
      },
    },
    async (request) => present(await service.get(request.params.id)),
  );

  app.patch(
    '/learners/:id',
    {
      schema: {
        tags: ['profile'],
        summary: 'Change skills, goal or gap overrides; the path is replanned keeping progress',
        params: IdParams,
        body: ProfileChangesSchema,
        response: { 200: LearnerDto.extend({ change: PathChangeDto }), ...errors },
      },
    },
    async (request) => {
      const { change, ...view } = await service.update(request.params.id, request.body);
      return { ...present(view), change };
    },
  );

  app.get(
    '/learners/:id/gaps',
    {
      schema: {
        tags: ['gap analysis'],
        summary: 'Skills missing for the goal, with prerequisites and transferable knowledge',
        params: IdParams,
        response: { 200: GapsDto, ...errors },
      },
    },
    async (request) => presentGaps(await service.gaps(request.params.id)),
  );

  app.get(
    '/learners/:id/progress',
    {
      schema: {
        tags: ['progress'],
        summary: 'What is done, what comes next and when the path will be finished',
        params: IdParams,
        response: { 200: ProgressDto, ...errors },
      },
    },
    async (request) => present(await service.get(request.params.id)).progress,
  );

  app.get(
    '/learners/:id/export.md',
    {
      schema: {
        tags: ['progress'],
        summary: 'The path as a Markdown checklist with topics, docs and projects',
        params: IdParams,
        produces: ['text/markdown'],
      },
    },
    async (request, reply) => {
      const input = await service.exportInput(request.params.id);
      return reply
        .type('text/markdown; charset=utf-8')
        .header('content-disposition', 'attachment; filename="learning-path.md"')
        .send(planToMarkdown(input, new Date().toISOString().slice(0, 10)));
    },
  );

  app.get(
    '/learners/:id/export.ics',
    {
      schema: {
        tags: ['progress'],
        summary: 'Open steps as daily study blocks for any calendar app (iCalendar)',
        params: IdParams,
        querystring: z.object({
          start: z.iso.date().exactOptional().describe('First study day, default tomorrow'),
          time: z
            .string()
            .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
            .default('19:00')
            .describe('Daily start time on your own calendar, HH:MM'),
        }),
        produces: ['text/calendar'],
      },
    },
    async (request, reply) => {
      const input = await service.exportInput(request.params.id);
      const now = new Date();
      const day =
        request.query.start ?? new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
      const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
      const [hour = 0, minute = 0] = request.query.time.split(':').map(Number);
      const ics = planToICalendar(input, {
        start: { year, month, day: date, hour, minute },
        stamp: now,
        uidPrefix: request.params.id,
      });
      return reply
        .type('text/calendar; charset=utf-8')
        .header('content-disposition', 'attachment; filename="learning-path.ics"')
        .send(ics);
    },
  );

  app.put(
    '/learners/:id/steps/:stepId',
    {
      schema: {
        tags: ['progress'],
        summary: 'Mark a step as todo, in progress, done or skipped',
        params: IdParams.extend({ stepId: z.string().min(1) }),
        body: z.object({ status: StepStatusSchema }),
        response: { 200: LearnerDto, ...errors },
      },
    },
    async (request) =>
      present(
        await service.setStepStatus(request.params.id, request.params.stepId, request.body.status),
      ),
  );

  app.put(
    '/learners/:id/steps/:stepId/topics',
    {
      schema: {
        tags: ['progress'],
        summary: 'Tick or untick a study topic of a step',
        params: IdParams.extend({ stepId: z.string().min(1) }),
        body: TopicDoneSchema,
        response: { 200: LearnerDto, ...errors },
      },
    },
    async (request) =>
      present(
        await service.setTopicDone(
          request.params.id,
          request.params.stepId,
          request.body.topic,
          request.body.done,
        ),
      ),
  );

  return Promise.resolve();
};
