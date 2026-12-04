import { describe, expect, it } from 'vitest';

import { InMemoryLearnerRepository } from '../src/application/in-memory-learner-repository.js';
import { compose } from '../src/composition.js';
import { loadConfig } from '../src/config.js';
import { loadCatalog } from '../src/infra/catalog-loader.js';

describe('compose', () => {
  it('uses Claude when a key is set and the fallback client otherwise', async () => {
    const catalog = await loadCatalog('data');
    const repo = new InMemoryLearnerRepository();
    expect(compose(loadConfig({}), catalog, repo).model).toBe('none');
    expect(compose(loadConfig({ ANTHROPIC_API_KEY: 'test-key' }), catalog, repo).model).toBe(
      'claude-opus-5-5',
    );
  });
});
