import type { LearnerRecord, LearnerRepository } from './ports.js';

/** Repository for tests and for running without a database file. */
export class InMemoryLearnerRepository implements LearnerRepository {
  readonly #records = new Map<string, LearnerRecord>();

  get(id: string): Promise<LearnerRecord | undefined> {
    return Promise.resolve(this.#records.get(id));
  }

  save(record: LearnerRecord): Promise<void> {
    this.#records.set(record.profile.id, record);
    return Promise.resolve();
  }

  list(): Promise<readonly LearnerRecord[]> {
    return Promise.resolve([...this.#records.values()]);
  }
}
