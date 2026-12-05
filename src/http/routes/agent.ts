import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentService } from '../../application/agent/agent-service.js';
import { FAULT_MODES, LLM_FAILURE_KINDS, type FaultMode } from '../../application/agent/llm.js';
import type { ResilientLlm } from '../../application/agent/resilient-llm.js';
import type { GapContext } from '../../domain/gap-analysis.js';
import { presentLearner } from '../presenters.js';
import { ErrorDto, IdParams, LearnerDto, StepStatusSchema } from '../schemas.js';

const FaultHeader = z.object({
  'x-llm-fault': z
    .enum(FAULT_MODES)
    .exactOptional()
    .describe('Demo switch: simulate an LLM failure for this request'),
});

const FailureKind = z.enum(LLM_FAILURE_KINDS);
const CallFacts = z.object({
  seq: z.number(),
  task: z.string(),
  at: z.number().describe('Epoch milliseconds when the call started'),
  attempts: z.number().describe('0 when the open circuit skipped the call'),
  latencyMs: z.number(),
  failures: z.array(FailureKind).readonly().describe('Failure of each failed attempt'),
});
const CallDto = z.discriminatedUnion('source', [
  CallFacts.extend({ source: z.literal('llm') }),
  CallFacts.extend({ source: z.literal('fallback'), reason: FailureKind }),
]);

const Checked = { applied: z.boolean(), note: z.string() };
const ChatActionDto = z.discriminatedUnion('tool', [
  z.object({
    tool: z.literal('set_status'),
    stepId: z.string(),
    status: StepStatusSchema,
    ...Checked,
  }),
  z.object({ tool: z.literal('move_before'), stepId: z.string(), before: z.string(), ...Checked }),
  z.object({ tool: z.literal('set_minutes'), minutesPerDay: z.number(), ...Checked }),
  z.object({ tool: z.literal('open_study'), stepId: z.string(), ...Checked }),
]);

const AgentMeta = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('llm'),
    model: z.string(),
    attempts: z.number(),
    latencyMs: z.number(),
  }),
  z.object({
    source: z.literal('fallback'),
    reason: z.string(),
    detail: z.string(),
    attempts: z.number(),
    latencyMs: z.number(),
  }),
]);

const withMeta = <T extends z.ZodType>(value: T) => z.object({ value, meta: AgentMeta });

const Advice = z.object({
  stepId: z.string(),
  why: z.string(),
  useWhatYouKnow: z.string(),
  practiceTask: z.string(),
  canSkip: z.boolean(),
});

export interface AgentRoutesOptions {
  readonly agent: AgentService;
  readonly catalog: GapContext;
  readonly llm: ResilientLlm;
  readonly model: string;
  readonly allowFaultHeader: boolean;
}

export const agentRoutes: FastifyPluginAsyncZod<AgentRoutesOptions> = (
  app,
  { agent, catalog, llm, model, allowFaultHeader },
) => {
  const fault = (headers: z.infer<typeof FaultHeader>): FaultMode | undefined =>
    allowFaultHeader ? headers['x-llm-fault'] : undefined;
  const errors = { 400: ErrorDto, 404: ErrorDto };

  app.get(
    '/agent/status',
    {
      schema: {
        tags: ['agent'],
        summary:
          'Which model answers, whether the circuit breaker is open, and if faults can be simulated',
        response: {
          200: z.object({
            model: z.string(),
            circuitOpen: z.boolean(),
            faultInjection: z.boolean(),
          }),
        },
      },
    },
    () => ({ model, circuitOpen: llm.circuitOpen, faultInjection: allowFaultHeader }),
  );

  app.get(
    '/agent/calls',
    {
      schema: {
        tags: ['agent'],
        summary:
          'Live monitor: recent LLM calls, who answered, retries, and circuit breaker health',
        querystring: z.object({
          after: z.coerce
            .number()
            .int()
            .min(0)
            .default(0)
            .describe('Only calls with a higher sequence number'),
        }),
        response: {
          200: z.object({
            health: z.object({
              circuit: z.enum(['closed', 'open']),
              reopensInMs: z.number(),
              consecutiveFailures: z.number(),
              threshold: z.number(),
              totals: z.object({ llm: z.number(), fallback: z.number() }),
            }),
            calls: z.array(CallDto).readonly(),
          }),
        },
      },
    },
    (request) => ({ health: llm.health(), calls: llm.recentCalls(request.query.after) }),
  );

  app.post(
    '/agent/goal-from-text',
    {
      schema: {
        tags: ['agent'],
        summary: 'Turn a job posting or project idea into goal skills from the skill graph',
        headers: FaultHeader,
        body: z.object({ text: z.string().trim().min(10).max(8000) }),
        response: {
          200: withMeta(
            z.object({
              summary: z.string(),
              skills: z
                .array(z.object({ name: z.string(), level: z.number(), why: z.string() }))
                .readonly(),
            }),
          ),
          ...errors,
        },
      },
    },
    (request) => agent.goalFromText(request.body.text, fault(request.headers)),
  );

  app.post(
    '/learners/:id/coach',
    {
      schema: {
        tags: ['agent'],
        summary: 'Personal coaching for every open step: why, what to reuse, a practice task',
        headers: FaultHeader,
        params: IdParams,
        response: {
          200: withMeta(
            z.object({
              overview: z.string(),
              steps: z.array(Advice).readonly(),
              orderConcerns: z.array(z.string()).readonly(),
            }),
          ),
          ...errors,
        },
      },
    },
    (request) => agent.coach(request.params.id, fault(request.headers)),
  );

  app.post(
    '/learners/:id/steps/:stepId/study',
    {
      schema: {
        tags: ['agent'],
        summary: 'What to study for a step: topics, docs link, tips and a project',
        headers: FaultHeader,
        params: IdParams.extend({ stepId: z.string().min(1) }),
        response: {
          200: withMeta(
            z.object({
              intro: z.string(),
              plan: z.object({
                stepId: z.string(),
                skillName: z.string(),
                fromLevel: z.number(),
                toLevel: z.number(),
                docsUrl: z.string().exactOptional(),
                topics: z
                  .array(
                    z.object({
                      title: z.string(),
                      level: z.number(),
                      done: z.boolean(),
                      tip: z.string().exactOptional(),
                    }),
                  )
                  .readonly(),
                project: z.string(),
              }),
            }),
          ),
          ...errors,
        },
      },
    },
    (request) => agent.study(request.params.id, request.params.stepId, fault(request.headers)),
  );

  app.post(
    '/learners/:id/steps/:stepId/quiz',
    {
      schema: {
        tags: ['agent'],
        summary: 'Start a short quiz that verifies a step; the answers stay on the server',
        headers: FaultHeader,
        params: IdParams.extend({ stepId: z.string().min(1) }),
        response: {
          200: withMeta(
            z.object({
              quizId: z.string(),
              stepId: z.string(),
              skillName: z.string(),
              questions: z
                .array(
                  z.object({
                    question: z.string(),
                    options: z.array(z.string()).readonly(),
                  }),
                )
                .readonly(),
            }),
          ),
          ...errors,
        },
      },
    },
    (request) => agent.startQuiz(request.params.id, request.params.stepId, fault(request.headers)),
  );

  app.post(
    '/learners/:id/quizzes/:quizId',
    {
      schema: {
        tags: ['progress'],
        summary:
          'Answer a quiz once; passing two thirds of an LLM-written quiz marks the step done',
        params: IdParams.extend({ quizId: z.string().min(1) }),
        body: z.object({
          answers: z
            .array(z.number().int().min(0).max(9))
            .max(10)
            .describe('Option index per question'),
        }),
        response: {
          200: z.object({
            score: z.number(),
            total: z.number(),
            passed: z.boolean(),
            source: z.enum(['llm', 'fallback']).describe('Who wrote the quiz'),
            verified: z.boolean().describe('True when this quiz marked the step done'),
            results: z
              .array(z.object({ correct: z.boolean(), answer: z.number(), explain: z.string() }))
              .readonly(),
            review: z.array(z.string()).readonly().describe('Topics answered wrong'),
            learner: LearnerDto,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const result = await agent.answerQuiz(
        request.params.id,
        request.params.quizId,
        request.body.answers,
      );
      return { ...result, learner: presentLearner(result.learner, catalog) };
    },
  );

  app.post(
    '/learners/:id/chat',
    {
      schema: {
        tags: ['agent'],
        summary:
          'Chat with the coach; it can finish, skip or move steps and change daily time through guarded tools',
        headers: FaultHeader,
        params: IdParams,
        body: z.object({
          message: z.string().trim().min(1).max(2000),
          history: z
            .array(
              z.object({
                role: z.enum(['learner', 'coach']),
                text: z.string().max(2000),
              }),
            )
            .max(10)
            .default([])
            .describe('The last few turns, oldest first'),
        }),
        response: {
          200: withMeta(
            z.object({
              reply: z.string(),
              actions: z.array(ChatActionDto).readonly(),
              learner: LearnerDto,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      const { id } = request.params;
      const { message, history } = request.body;
      const outcome = await agent.chat(id, message, history, fault(request.headers));
      return {
        ...outcome,
        value: { ...outcome.value, learner: presentLearner(outcome.value.learner, catalog) },
      };
    },
  );

  app.post(
    '/learners/:id/debate',
    {
      schema: {
        tags: ['agent'],
        summary: 'Argue about the order of the steps; the agent agrees or pushes back',
        headers: FaultHeader,
        params: IdParams,
        body: z.object({
          stepId: z.string().min(1),
          moveBefore: z.string().min(1),
          argument: z.string().trim().min(3).max(2000),
        }),
        response: {
          200: withMeta(
            z.object({
              verdict: z.enum(['agree', 'disagree']),
              reply: z.string(),
              applied: z.boolean(),
              guardrail: z.boolean(),
            }),
          ),
          ...errors,
        },
      },
    },
    (request) => agent.debate(request.params.id, request.body, fault(request.headers)),
  );

  return Promise.resolve();
};
