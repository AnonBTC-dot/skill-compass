import type { LearningPath } from '../domain/learning-path.js';
import type { Profile } from '../domain/profile.js';

/** A learner's profile together with their current learning path. */
export interface LearnerRecord {
  readonly profile: Profile;
  readonly path: LearningPath;
  readonly updatedAt: string;
}

export interface LearnerRepository {
  get(id: string): Promise<LearnerRecord | undefined>;
  save(record: LearnerRecord): Promise<void>;
  list(): Promise<readonly LearnerRecord[]>;
}
