import { describe, expect, it } from 'vitest';

import { fallbackQuiz, gradeQuiz, QUIZ_SIZE, shuffleOptions, type QuizQuestion } from './quiz.js';

const topics = ['Closures', 'Promises', 'Modules', 'Prototypes'];
const otherTopics = ['Joins', 'Indexes', 'Pods', 'Services', 'Hooks', 'Props', 'Goroutines'];

describe('fallbackQuiz', () => {
  it('asks which topic belongs to the skill, with distractors from other skills', () => {
    const quiz = fallbackQuiz('JavaScript', topics, otherTopics, 7);
    expect(quiz).toHaveLength(QUIZ_SIZE);
    for (const q of quiz) {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(topics).toContain(q.options[q.answer]);
      expect(q.options.filter((o) => topics.includes(o))).toHaveLength(1);
      expect(q.question).toContain('JavaScript');
    }
  });

  it('is reproducible for the same seed', () => {
    expect(fallbackQuiz('JavaScript', topics, otherTopics, 3)).toEqual(
      fallbackQuiz('JavaScript', topics, otherTopics, 3),
    );
  });

  it('never repeats an option, even when other skills share topic names', () => {
    const repeated = ['Auth', 'auth', 'Auth', 'Forms', 'Forms', 'Pods', 'Hooks'];
    for (let seed = 0; seed < 20; seed++) {
      for (const q of fallbackQuiz('JavaScript', topics, repeated, seed)) {
        expect(new Set(q.options.map((o) => o.toLowerCase())).size).toBe(4);
      }
    }
  });

  it('writes no quiz when there are too few distractors', () => {
    expect(fallbackQuiz('JavaScript', topics, ['Pods', 'pods', 'Hooks'], 1)).toEqual([]);
  });

  it('asks fewer questions when there are fewer topics', () => {
    expect(fallbackQuiz('JavaScript', ['Closures'], otherTopics, 1)).toHaveLength(1);
    expect(fallbackQuiz('JavaScript', [], otherTopics, 1)).toEqual([]);
  });
});

describe('shuffleOptions', () => {
  it('moves the options and keeps the answer pointing at the same text', () => {
    const q: QuizQuestion = {
      topic: 't',
      question: 'q',
      options: ['right', 'a', 'b', 'c'],
      answer: 0,
      explain: 'e',
    };
    const shuffled = shuffleOptions(q, () => 0.99);
    expect(shuffled.options[shuffled.answer]).toBe('right');
    expect([...shuffled.options].sort()).toEqual([...q.options].sort());
  });
});

describe('gradeQuiz', () => {
  const quiz = fallbackQuiz('JavaScript', topics, otherTopics, 7);
  const right = quiz.map((q) => q.answer);

  it('passes with two of three right and lists topics to review', () => {
    const answers = [...right];
    answers[2] = ((right[2] ?? 0) + 1) % 4;
    const grade = gradeQuiz(quiz, answers);
    expect(grade).toMatchObject({ score: 2, total: 3, passed: true });
    expect(grade.review).toEqual([quiz[2]?.topic]);
    expect(grade.results[2]).toMatchObject({ correct: false, answer: right[2] });
  });

  it('fails with one right, and counts missing answers as wrong', () => {
    expect(gradeQuiz(quiz, [right[0] ?? 0])).toMatchObject({ score: 1, passed: false });
  });
});
