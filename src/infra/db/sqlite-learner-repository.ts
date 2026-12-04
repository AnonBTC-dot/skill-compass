import Database from 'better-sqlite3';

import type { LearnerRecord, LearnerRepository } from '../../application/ports.js';
import { LearnerRecordSchema } from './learner-schema.js';

const MIGRATIONS: readonly string[] = [
  `CREATE TABLE learners (
     id         TEXT PRIMARY KEY,
     data       TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
];

interface Row {
  readonly data: string;
}

/**
 * Stores each learner as one JSON document, validated on read. SQLite keeps the service
 * a single process with no external database to install for the judges.
 */
export class SqliteLearnerRepository implements LearnerRepository {
  readonly #db: Database.Database;

  constructor(filename: string) {
    this.#db = new Database(filename);
    this.#db.pragma('journal_mode = WAL');
    this.#migrate();
  }

  get(id: string): Promise<LearnerRecord | undefined> {
    return defer(() => {
      const row = this.#db.prepare<[string], Row>('SELECT data FROM learners WHERE id = ?').get(id);
      return row && parse(row);
    });
  }

  save(record: LearnerRecord): Promise<void> {
    return defer(() => {
      this.#db
        .prepare(
          `INSERT INTO learners (id, data, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
        )
        .run(record.profile.id, JSON.stringify(record), record.updatedAt);
    });
  }

  list(): Promise<readonly LearnerRecord[]> {
    return defer(() =>
      this.#db
        .prepare<[], Row>('SELECT data FROM learners ORDER BY updated_at DESC')
        .all()
        .map(parse),
    );
  }

  close(): void {
    this.#db.close();
  }

  #migrate(): void {
    const version = this.#db.pragma('user_version', { simple: true });
    const current = typeof version === 'number' ? version : 0;
    const pending = MIGRATIONS.slice(current);
    if (pending.length === 0) return;
    this.#db.transaction(() => {
      for (const sql of pending) this.#db.exec(sql);
      this.#db.pragma(`user_version = ${String(MIGRATIONS.length)}`);
    })();
  }
}

function parse(row: Row): LearnerRecord {
  return LearnerRecordSchema.parse(JSON.parse(row.data));
}

/** Runs synchronous driver code so that a thrown error becomes a rejected promise. */
function defer<T>(fn: () => T): Promise<T> {
  return new Promise((resolve) => {
    resolve(fn());
  });
}
