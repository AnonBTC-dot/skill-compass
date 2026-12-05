import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import {
  fallbackQuiz,
  gradeQuiz,
  OPTION_COUNT,
  QUIZ_SIZE,
  shuffleOptions,
  type QuizGrade,
  type QuizQuestion,
} from '../../domain/quiz.js';
import { InvalidInputError, NotFoundError } from '../errors.js';
import type { LearnerService, LearnerView } from '../learner-service.js';
import type { FaultMode } from './llm.js';
import { describeLearner, SYSTEM } from './prompts.js';
import type { AgentOutcome, ResilientLlm } from './resilient-llm.js';

/** A quiz as the learner sees it: no answers. */
export interface QuizSheet {
  readonly quizId: string;
  readonly stepId: string;
  readonly skillName: string;
  /** No answers, and no topic: in the built-in quiz the topic is the right option. */
  readonly questions: readonly Pick<QuizQuestion, 'question' | 'options'>[];
}

export interface QuizResult extends QuizGrade {
  /** Who wrote the quiz. Only a quiz from the LLM can verify a step. */
  readonly source: 'llm' | 'fallback';
  /** True when this quiz marked the step done. */
  readonly verified: boolean;
  readonly learner: LearnerView;
}

interface PendingQuiz {
  readonly learnerId: string;
  readonly stepId: string;
  readonly questions: readonly QuizQuestion[];
  readonly source: 'llm' | 'fallback';
  readonly expiresAt: number;
}

const TTL_MS = 60 * 60 * 1000;
const MAX_PENDING = 500;

/**
 * Verifies a step with a short quiz. The LLM writes questions about the step's study topics;
 * the answers stay on the server until the learner submits, and passing marks the step done.
 * Without the LLM, the built-in quiz asks the learner to pick the skill's topics.
 */
export class StepQuiz {
  readonly #llm: ResilientLlm;
  readonly #learners: LearnerService;
  readonly #now: () => number;
  readonly #random: () => number;
  readonly #newId: () => string;
  /** Pending quizzes, oldest first. In memory: a restart only means asking for a new quiz. */
  readonly #pending = new Map<string, PendingQuiz>();

  constructor(deps: {
    readonly llm: ResilientLlm;
    readonly learners: LearnerService;
    readonly now?: () => number;
    readonly random?: () => number;
    readonly newId?: () => string;
  }) {
    this.#llm = deps.llm;
    this.#learners = deps.learners;
    this.#now = deps.now ?? Date.now;
    this.#random = deps.random ?? Math.random;
    this.#newId = deps.newId ?? randomUUID;
  }

  async start(
    learnerId: string,
    stepId: string,
    fault?: FaultMode,
  ): Promise<AgentOutcome<QuizSheet>> {
    const plan = await this.#learners.studyPlan(learnerId, stepId);
    const view = await this.#learners.get(learnerId);
    const [first, ...rest] = plan.topics.map((t) => t.title);
    if (first === undefined) throw new InvalidInputError('This step has no topics to quiz on');
    const topics = [first, ...rest];

    const schema = z.object({
      questions: z
        .array(
          z.object({
            topic: z.enum(topics).describe('The topic this question checks; topics may repeat'),
            question: z.string().describe('A short question that needs understanding, not recall'),
            options: z.array(z.string()).describe(`Exactly ${String(OPTION_COUNT)} options`),
            answer: z.number().describe('Index of the right option, 0-based'),
            explain: z.string().describe('One sentence: why the right option is right'),
          }),
        )
        .describe(`Exactly ${String(QUIZ_SIZE)} questions`),
    });
    const outcome = await this.#llm.run(
      {
        task: 'quiz',
        system: SYSTEM,
        prompt: `${describeLearner(view, this.#learners)}

Write a ${String(QUIZ_SIZE)}-question multiple-choice quiz that checks the learner reached level ${String(plan.toLevel)} in "${plan.skillName}". Spread the questions over these topics (reuse a topic when there are fewer than ${String(QUIZ_SIZE)}):
${topics.map((t) => `- ${t}`).join('\n')}

Each question has ${String(OPTION_COUNT)} plausible options and exactly one right answer. Test understanding with a small scenario or code idea, not definitions.`,
        schema,
        maxTokens: 3000,
      },
      () => ({
        questions: fallbackQuiz(
          plan.skillName,
          topics,
          this.#otherTopics(stepId, view),
          Math.floor(this.#random() * 2 ** 32),
        ),
      }),
      { ...(fault && { fault }), accept: checkQuestions },
    );

    const questions = outcome.value.questions
      .slice(0, QUIZ_SIZE)
      .map((q) => (outcome.meta.source === 'llm' ? shuffleOptions(q, this.#random) : q));
    if (questions.length === 0) throw new InvalidInputError('Not enough topics for a quiz');
    const quizId = this.#newId();
    this.#remember(quizId, {
      learnerId,
      stepId,
      questions,
      source: outcome.meta.source,
      expiresAt: this.#now() + TTL_MS,
    });
    return {
      ...outcome,
      value: {
        quizId,
        stepId,
        skillName: plan.skillName,
        questions: questions.map(({ question, options }) => ({ question, options })),
      },
    };
  }

  /** Grades a quiz once. Passing marks the step done; failing lists the topics to review. */
  async answer(learnerId: string, quizId: string, answers: readonly number[]): Promise<QuizResult> {
    const quiz = this.#pending.get(quizId);
    if (quiz?.learnerId !== learnerId || quiz.expiresAt <= this.#now()) {
      throw new NotFoundError('This quiz is not open any more; start a new one');
    }
    this.#pending.delete(quizId);
    const grade = gradeQuiz(quiz.questions, answers);
    let learner = await this.#learners.get(learnerId);
    const step = learner.path.steps.find((s) => s.id === quiz.stepId);
    // A step that is gone or already done is not verified again.
    // The built-in quiz only checks the learner knows the topics' names: it never verifies.
    const verified = grade.passed && quiz.source === 'llm' && (step?.status ?? 'done') !== 'done';
    if (verified) learner = await this.#learners.setStepStatus(learnerId, quiz.stepId, 'done');
    return { ...grade, source: quiz.source, verified, learner };
  }

  /**
   * Distractors for the built-in quiz: topics of skills in other trees of the graph that share
   * no notable word with this skill's topics, so no wrong option is secretly right.
   */
  #otherTopics(stepId: string, view: LearnerView): readonly string[] {
    const { graph, guides } = this.#learners.catalog;
    const skillId = view.path.steps.find((s) => s.id === stepId)?.skillId;
    if (skillId === undefined) return [];
    const root = (id: number): number => graph.ancestorsOf(id).at(-1)?.id ?? id;
    const ownWords = new Set((guides.get(skillId)?.topics ?? []).flatMap(notableWords));
    return [...guides]
      .filter(([id]) => root(id) !== root(skillId))
      .flatMap(([, guide]) => guide.topics)
      .filter((topic) => !notableWords(topic).some((w) => ownWords.has(w)));
  }

  #remember(quizId: string, quiz: PendingQuiz): void {
    const now = this.#now();
    for (const [id, pending] of this.#pending) {
      // A new quiz for the same step replaces the open one, so one learner cannot fill the store.
      const replaced = pending.learnerId === quiz.learnerId && pending.stepId === quiz.stepId;
      if (pending.expiresAt <= now || replaced) this.#pending.delete(id);
    }
    this.#pending.set(quizId, quiz);
    for (const id of this.#pending.keys()) {
      if (this.#pending.size <= MAX_PENDING) break;
      this.#pending.delete(id);
    }
  }
}

function notableWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\d]+/u)
    .filter((w) => w.length > 3);
}

/** Semantic checks the schema cannot express to the LLM API. */
function checkQuestions(value: {
  readonly questions: readonly QuizQuestion[];
}): string | undefined {
  if (value.questions.length < QUIZ_SIZE) return `Expected ${String(QUIZ_SIZE)} questions`;
  for (const q of value.questions.slice(0, QUIZ_SIZE)) {
    if (q.question.trim() === '' || q.explain.trim() === '') return 'Empty question or explanation';
    if (q.options.some((o) => o.trim() === '')) return 'Empty option';
    if (q.options.length !== OPTION_COUNT) return `Expected ${String(OPTION_COUNT)} options`;
    if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== OPTION_COUNT) {
      return 'Options repeat';
    }
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= OPTION_COUNT) {
      return 'Answer index out of range';
    }
  }
  return undefined;
}
