import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

import type { LearnerRecord } from '../../application/ports.js';
import { SqliteLearnerRepository } from './sqlite-learner-repository.js';

const record = (id: string, updatedAt: string): LearnerRecord => ({
  profile: {
    id,
    name: 'Ada',
    experienceYears: 2,
    skills: [{ skillId: 7, level: 3 }],
    goal: { kind: 'stack', skillIds: [26] },
    overrides: { added: [], removed: [] },
    minutesPerDay: 20,
  },
  path: {
    totalHours: 8,
    steps: [
      {
        id: 'skill-26',
        skillId: 26,
        skillName: 'TypeScript',
        fromLevel: 0,
        toLevel: 3,
        estimatedHours: 8,
        reason: 'goal',
        dependsOn: [],
        transferFrom: 'JavaScript',
        status: 'in_progress',
        topicsDone: ['Generics'],
      },
    ],
  },
  updatedAt,
});

describe('SqliteLearnerRepository', () => {
  it('round-trips records and lists the most recent first', async () => {
    const repo = new SqliteLearnerRepository(':memory:');
    await repo.save(record('a', '2026-12-05T08:00:00.000Z'));
    await repo.save(record('b', '2026-12-05T09:00:00.000Z'));
    await repo.save({ ...record('a', '2026-12-05T10:00:00.000Z') });

    expect(await repo.get('a')).toEqual(record('a', '2026-12-05T10:00:00.000Z'));
    expect(await repo.get('missing')).toBeUndefined();
    expect((await repo.list()).map((r) => r.profile.id)).toEqual(['a', 'b']);
    repo.close();
  });

  it('rejects a corrupt stored row instead of returning bad data', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'sc-')), 'db.sqlite');
    new SqliteLearnerRepository(file).close();
    const raw = new Database(file);
    raw.prepare('INSERT INTO learners VALUES (?, ?, ?)').run('x', '{"profile":{}}', 'now');
    raw.close();
    const repo = new SqliteLearnerRepository(file);
    await expect(repo.get('x')).rejects.toThrow();
    repo.close();
  });

  it('keeps data when reopened (migrations run once)', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'sc-')), 'db.sqlite');
    const first = new SqliteLearnerRepository(file);
    await first.save(record('a', '2026-12-05T08:00:00.000Z'));
    first.close();
    const second = new SqliteLearnerRepository(file);
    expect((await second.list()).map((r) => r.profile.id)).toEqual(['a']);
    second.close();
  });
});
