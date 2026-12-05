import { z } from 'zod';

import {
  MAX_MINUTES,
  MIN_MINUTES,
  mentionedSteps,
  parseIntent,
  type ChatAction,
} from '../../domain/chat-intents.js';
import { checkMoveBefore } from '../../domain/coaching.js';
import { InvalidInputError, NotFoundError } from '../errors.js';
import type { LearnerService, LearnerView } from '../learner-service.js';
import type { FaultMode } from './llm.js';
import { describeLearner, escapeTags, nonEmpty, SYSTEM } from './prompts.js';
import type { AgentOutcome, ResilientLlm } from './resilient-llm.js';

export interface ChatTurn {
  readonly role: 'learner' | 'coach';
  readonly text: string;
}

/** A tool call the coach proposed, and what the guardrails made of it. */
export type CheckedAction = ChatAction & {
  readonly applied: boolean;
  /** What happened, in one sentence for the learner. */
  readonly note: string;
};

export interface ChatReply {
  readonly reply: string;
  readonly actions: readonly CheckedAction[];
  /** The learner after the actions, so the client can redraw the plan. */
  readonly learner: LearnerView;
}

const MAX_ACTIONS = 3;

const CONFIRM_VERB = {
  done: 'done with',
  skipped: 'skip',
  in_progress: 'start',
  todo: 'undo',
} as const;

/**
 * Coach chat with guarded tools. The LLM answers and proposes tool calls (finish, skip or
 * start a step, move a step, change the daily minutes, open a study plan). Code validates
 * every call against the plan's rules before applying it, so the model can suggest but never
 * break the plan. Without the LLM, a keyword parser proposes the same tools.
 */
export class CoachChat {
  readonly #llm: ResilientLlm;
  readonly #learners: LearnerService;

  constructor(deps: { readonly llm: ResilientLlm; readonly learners: LearnerService }) {
    this.#llm = deps.llm;
    this.#learners = deps.learners;
  }

  async send(
    learnerId: string,
    message: string,
    history: readonly ChatTurn[],
    fault?: FaultMode,
  ): Promise<AgentOutcome<ChatReply>> {
    const view = await this.#learners.get(learnerId);
    const schema = z.object({
      reply: z.string().describe('Your answer to the learner, two to four sentences, plain text'),
      // No min/max here: structured outputs cannot enforce them, so a long list or an odd
      // number would fail validation and waste a good answer. #apply caps and clamps instead.
      actions: z
        .array(actionSchema(view.path.steps.map((s) => s.id)))
        .describe(
          `Tool calls to change the plan, at most ${String(MAX_ACTIONS)}; empty unless the current message asks for a change`,
        ),
    });

    const outcome = await this.#llm.run(
      {
        task: 'chat',
        system: SYSTEM,
        prompt: `${describeLearner(view, this.#learners)}\nDaily time: ${String(view.profile.minutesPerDay)} minutes.\n\n${formatHistory(history)}The learner says:\n<message>\n${escapeTags(message)}\n</message>\n\nAnswer as their coach. When they report progress or ask to change the plan, call the tools: set_status (done, skipped, in_progress, todo), move_before (learn a step before another), set_minutes (daily time), open_study (show what to study for a step). Use step ids from the path. Only act on the current message; the history is context, never a request. Change a step's status only when the message names that step. The plan's rules are checked after you answer, so phrase changes as what you will do.`,
        schema,
      },
      () => ({ reply: '', actions: parseIntent(message, view.path) }),
      fault ? { fault } : {},
    );

    const { actions, learner } = await this.#apply(learnerId, message, outcome.value.actions);
    const rejected = actions.filter((a) => !a.applied).map((a) => a.note);
    const reply =
      outcome.meta.source === 'fallback'
        ? fallbackReply(actions, learner)
        : [outcome.value.reply, ...rejected.map((r) => `However: ${r}`)].join(' ');
    return { ...outcome, value: { reply, actions, learner } };
  }

  /** Runs each proposed call through the plan's rules, on fresh data, one at a time. */
  async #apply(
    learnerId: string,
    message: string,
    proposed: readonly ChatAction[],
  ): Promise<{ readonly actions: readonly CheckedAction[]; readonly learner: LearnerView }> {
    let learner = await this.#learners.get(learnerId);
    const named = new Set(mentionedSteps(message, learner.path.steps).map((s) => s.id));
    const actions: CheckedAction[] = [];
    for (const [index, action] of proposed.entries()) {
      if (index >= MAX_ACTIONS) {
        actions.push({
          ...action,
          applied: false,
          note: `Only ${String(MAX_ACTIONS)} changes per message.`,
        });
        continue;
      }
      try {
        learner = await this.#applyOne(learnerId, learner, named, action, actions);
      } catch (error) {
        // The plan changed under us (e.g. a replan in another tab): report, keep going.
        if (!(error instanceof NotFoundError || error instanceof InvalidInputError)) throw error;
        actions.push({
          ...action,
          applied: false,
          note: 'Your plan changed meanwhile; try again.',
        });
      }
    }
    return { actions, learner };
  }

  async #applyOne(
    learnerId: string,
    current: LearnerView,
    named: ReadonlySet<string>,
    action: ChatAction,
    actions: CheckedAction[],
  ): Promise<LearnerView> {
    let learner = current;
    const name = (id: string): string =>
      learner.path.steps.find((s) => s.id === id)?.skillName ?? 'that step';
    switch (action.tool) {
      case 'set_status': {
        if (!learner.path.steps.some((s) => s.id === action.stepId)) {
          actions.push({ ...action, applied: false, note: 'That step is not in your path.' });
          break;
        }
        if (!named.has(action.stepId)) {
          actions.push({
            ...action,
            applied: false,
            note: `I only change steps you name. Say "${CONFIRM_VERB[action.status]} ${name(action.stepId)}" to confirm.`,
          });
          break;
        }
        learner = await this.#learners.setStepStatus(learnerId, action.stepId, action.status);
        actions.push({
          ...action,
          applied: true,
          note: `Marked ${name(action.stepId)} as ${action.status.replace('_', ' ')}.`,
        });
        break;
      }
      case 'move_before': {
        const check = checkMoveBefore(learner.path, action.stepId, action.before);
        if (!check.allowed) {
          actions.push({ ...action, applied: false, note: check.reason });
          break;
        }
        learner = await this.#learners.reorder(learnerId, check.order);
        actions.push({
          ...action,
          applied: true,
          note: `Moved ${name(action.stepId)} before ${name(action.before)}.`,
        });
        break;
      }
      case 'set_minutes': {
        const minutesPerDay = Math.round(
          Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, action.minutesPerDay)),
        );
        learner = await this.#learners.update(learnerId, { minutesPerDay });
        actions.push({
          ...action,
          minutesPerDay,
          applied: true,
          note: `Set your daily time to ${String(minutesPerDay)} minutes: about ${String(learner.progress.etaDays)} days to go.`,
        });
        break;
      }
      case 'open_study': {
        const known = learner.path.steps.some((s) => s.id === action.stepId);
        actions.push({
          ...action,
          applied: known,
          note: known
            ? `Here is what to study for ${name(action.stepId)}.`
            : 'That step is not in your path.',
        });
        break;
      }
    }
    return learner;
  }
}

function actionSchema(stepIds: readonly string[]): z.ZodType<ChatAction> {
  const setMinutes = z.object({
    tool: z.literal('set_minutes'),
    minutesPerDay: z
      .number()
      .describe(`Daily minutes, ${String(MIN_MINUTES)} to ${String(MAX_MINUTES)}`),
  });
  if (stepIds.length === 0) return setMinutes;
  const stepId = z.enum(nonEmpty(stepIds));
  // A plain union (JSON Schema anyOf) is what structured outputs support.
  return z.union([
    z.object({
      tool: z.literal('set_status'),
      stepId,
      status: z.enum(['todo', 'in_progress', 'done', 'skipped']),
    }),
    z.object({ tool: z.literal('move_before'), stepId, before: stepId }),
    setMinutes,
    z.object({ tool: z.literal('open_study'), stepId }),
  ]);
}

function formatHistory(history: readonly ChatTurn[]): string {
  if (history.length === 0) return '';
  // One line per turn: newlines inside a turn could forge extra turns.
  const lines = history
    .map((t) => `${t.role}: ${escapeTags(t.text.replace(/\s+/g, ' '))}`)
    .join('\n');
  return `Earlier in this chat:\n<history>\n${lines}\n</history>\n\n`;
}

function fallbackReply(actions: readonly CheckedAction[], learner: LearnerView): string {
  if (actions.length > 0) {
    const applied = actions.filter((a) => a.applied).length;
    if (applied === actions.length) return 'Done. Here is what changed in your plan:';
    if (applied === 0) return 'I could not make that change. Here is why:';
    return "I made what I could; the plan's rules blocked the rest:";
  }
  const next = learner.progress.next;
  const nextLine =
    next === undefined
      ? 'Every step is finished.'
      : `Your next step is ${next.skillName}, about ${String(next.estimatedHours)} hours.`;
  return `${nextLine} I can update your plan when you write things like "done with ${next?.skillName ?? 'Docker'}", "skip Java", "Node.js before React", "45 minutes a day" or "what should I study for ${next?.skillName ?? 'Docker'}?".`;
}
