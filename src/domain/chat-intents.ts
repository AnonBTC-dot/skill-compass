import type { LearningPath, Step, StepStatus } from './learning-path.js';

/**
 * What the coach chat may do to a learner's plan. The LLM proposes these; code checks and
 * applies them, so the model never writes to the plan directly.
 */
export type ChatAction =
  | { readonly tool: 'set_status'; readonly stepId: string; readonly status: StepStatus }
  | { readonly tool: 'move_before'; readonly stepId: string; readonly before: string }
  | { readonly tool: 'set_minutes'; readonly minutesPerDay: number }
  | { readonly tool: 'open_study'; readonly stepId: string };

export const MIN_MINUTES = 5;
export const MAX_MINUTES = 600;

/** Words that mark an intent, in English and Spanish. Matched as whole words. */
const INTENTS = {
  done: ['done', 'finished', 'completed', 'learned', 'terminé', 'termine', 'terminado', 'acabé'],
  skipped: ['skip', 'skipped', 'already know', 'ya sé', 'ya se', 'saltar', 'salta', 'omitir'],
  in_progress: ['start', 'starting', 'started', 'working on', 'empiezo', 'empecé', 'empezar'],
  todo: ['undo', 'reopen', 'not done', 'deshacer'],
  study: ['study', 'learn', 'what should', 'topics', 'estudiar', 'estudio', 'aprender', 'temas'],
  before: ['before', 'antes'],
} as const satisfies Record<string, readonly string[]>;

const STATUSES = ['todo', 'done', 'skipped', 'in_progress'] as const;

/** Daily time only counts with a per-day marker, so "done in 30 minutes" changes nothing. */
const DAILY_MINUTES =
  /(\d{1,3})\s*(?:min|mins|minutes|minutos)\s*(?:a day|per day|each day|daily|al día|al dia|por día|por dia|diarios)(?![\p{L}\d])/u;

/**
 * Deterministic reading of a chat message, used when the LLM is unavailable. It understands
 * the few commands the chat advertises: finish, skip, start or reopen a step, move a step
 * before another, change the daily minutes, and ask what to study.
 */
export function parseIntent(message: string, path: LearningPath): readonly ChatAction[] {
  const text = message.toLowerCase();
  const mentions = findMentions(text, path.steps);
  const mentioned = mentions.map((m) => m.step);
  const actions: ChatAction[] = [];

  const minutes = DAILY_MINUTES.exec(text)?.[1];
  if (minutes !== undefined) {
    actions.push({
      tool: 'set_minutes',
      minutesPerDay: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Number(minutes))),
    });
  }

  const [first, second] = mentioned;
  if (first !== undefined && second !== undefined && hasAny(text, INTENTS.before)) {
    actions.push({ tool: 'move_before', stepId: first.id, before: second.id });
    return actions;
  }

  const keywords = statusKeywords(text);
  if (keywords.length > 0) {
    // Each step takes the status word nearest to its name: "finished X, starting Y".
    for (const { step, at } of mentions) {
      const nearest = keywords.reduce((best, k) =>
        Math.abs(k.at - at) < Math.abs(best.at - at) ? k : best,
      );
      actions.push({ tool: 'set_status', stepId: step.id, status: nearest.status });
    }
  } else if (first !== undefined && hasAny(text, INTENTS.study)) {
    actions.push({ tool: 'open_study', stepId: first.id });
  }
  return actions;
}

/** Steps whose skill is named in the text, in the order they appear; longest name wins. */
export function mentionedSteps(text: string, steps: readonly Step[]): readonly Step[] {
  return findMentions(text.toLowerCase(), steps).map((m) => m.step);
}

interface Mention {
  readonly step: Step;
  readonly at: number;
}

function findMentions(text: string, steps: readonly Step[]): readonly Mention[] {
  const hits = steps
    .map((step) => ({ step, at: wordIndex(text, step.skillName.toLowerCase()) }))
    .filter((hit) => hit.at >= 0)
    .sort((a, b) => a.at - b.at || b.step.skillName.length - a.step.skillName.length);
  const result: Mention[] = [];
  let coveredUntil = -1;
  for (const hit of hits) {
    if (hit.at < coveredUntil) continue;
    result.push(hit);
    coveredUntil = hit.at + hit.step.skillName.length;
  }
  return result;
}

interface StatusKeyword {
  readonly status: (typeof STATUSES)[number];
  readonly at: number;
  readonly end: number;
}

/** Every status word in the text; a word inside a longer one ("done" in "not done") is dropped. */
function statusKeywords(text: string): readonly StatusKeyword[] {
  const found = STATUSES.flatMap((status) =>
    INTENTS[status].flatMap((word) =>
      [...text.matchAll(wordPattern(word, 'gu'))].map((m) => ({
        status,
        at: m.index,
        end: m.index + word.length,
      })),
    ),
  );
  return found.filter(
    (k) =>
      !found.some((o) => o !== k && o.at <= k.at && o.end >= k.end && o.end - o.at > k.end - k.at),
  );
}

function hasAny(text: string, words: readonly string[]): boolean {
  return words.some((word) => wordIndex(text, word) >= 0);
}

/** Index of `word` in `text` as a whole word (letters and digits count as word characters). */
function wordIndex(text: string, word: string): number {
  return wordPattern(word, 'u').exec(text)?.index ?? -1;
}

function wordPattern(word: string, flags: string): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\d])${escaped}(?![\\p{L}\\d])`, flags);
}
