import type { GapContext } from '../domain/gap-analysis.js';
import type { StudyGuides } from '../domain/study.js';

/** Everything loaded from the data directory at startup. */
export interface Catalog extends GapContext {
  readonly guides: StudyGuides;
}
