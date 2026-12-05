/** A multiple-choice question about one study topic of a step. */
export interface QuizQuestion {
  readonly topic: string;
  readonly question: string;
  readonly options: readonly string[];
  /** Index of the right option. */
  readonly answer: number;
  /** Why the right answer is right, shown after grading. */
  readonly explain: string;
}

export interface QuestionResult {
  readonly correct: boolean;
  readonly answer: number;
  readonly explain: string;
}

export interface QuizGrade {
  readonly score: number;
  readonly total: number;
  readonly passed: boolean;
  readonly results: readonly QuestionResult[];
  /** Topics of the questions answered wrong. */
  readonly review: readonly string[];
}

export const QUIZ_SIZE = 3;
export const OPTION_COUNT = 4;
/** Share of right answers that verifies a step. */
export const PASS_RATIO = 2 / 3;

/**
 * The quiz the built-in planner can write without an LLM: for each topic, pick it out from
 * topics of other skills. It checks that the learner knows what the skill covers, not depth;
 * the LLM writes the real questions. Deterministic for a given seed.
 */
export function fallbackQuiz(
  skillName: string,
  topics: readonly string[],
  otherTopics: readonly string[],
  seed: number,
): readonly QuizQuestion[] {
  const random = seededRandom(seed);
  const own = new Set(topics.map((t) => t.toLowerCase()));
  const pool = [
    ...new Map(
      otherTopics.filter((t) => !own.has(t.toLowerCase())).map((t) => [t.toLowerCase(), t]),
    ).values(),
  ];
  if (pool.length < OPTION_COUNT - 1) return [];
  return pickSome(topics, QUIZ_SIZE, random).map((topic) => {
    const distractors = pickSome(pool, OPTION_COUNT - 1, random);
    return shuffleOptions(
      {
        topic,
        question: `Which of these is a ${skillName} topic at your level?`,
        options: [topic, ...distractors],
        answer: 0,
        explain: `"${topic}" is on your ${skillName} study list; the others belong to other skills.`,
      },
      random,
    );
  });
}

/** Moves the options around so the right answer is not always first. */
export function shuffleOptions(question: QuizQuestion, random: () => number): QuizQuestion {
  const order = shuffled(
    question.options.map((_, i) => i),
    random,
  );
  return {
    ...question,
    options: order.flatMap((i) => question.options[i] ?? []),
    answer: order.indexOf(question.answer),
  };
}

export function gradeQuiz(
  questions: readonly QuizQuestion[],
  answers: readonly number[],
): QuizGrade {
  const results = questions.map((q, i) => ({
    correct: answers[i] === q.answer,
    answer: q.answer,
    explain: q.explain,
  }));
  const score = results.filter((r) => r.correct).length;
  return {
    score,
    total: questions.length,
    passed: questions.length > 0 && score / questions.length >= PASS_RATIO - 1e-9,
    results,
    review: questions.filter((_, i) => results[i]?.correct !== true).map((q) => q.topic),
  };
}

function pickSome<T>(items: readonly T[], count: number, random: () => number): T[] {
  return shuffled(items, random).slice(0, count);
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = copy[i];
    const b = copy[j];
    if (a === undefined || b === undefined) continue;
    copy[i] = b;
    copy[j] = a;
  }
  return copy;
}

/** Small deterministic generator (mulberry32), so a fallback quiz can be reproduced. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
