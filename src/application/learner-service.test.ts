import { describe, expect, it } from 'vitest';

import { ctx } from '../../test/fixtures/domain.js';
import { InvalidInputError } from './errors.js';
import { InMemoryLearnerRepository } from './in-memory-learner-repository.js';
import { LearnerService } from './learner-service.js';

async function setup() {
  const service = new LearnerService({
    repository: new InMemoryLearnerRepository(),
    catalog: ctx,
    newId: () => 'l1',
  });
  const view = await service.create({
    name: 'Ada',
    experienceYears: 1,
    skills: [{ skill: 'javascript', level: 4 }],
    goal: { kind: 'stack', skills: ['TypeScript', 'Docker'] },
  });
  return { service, ids: view.path.steps.map((s) => s.id) };
}

describe('LearnerService.reorder', () => {
  it('applies a new order that lists every step once', async () => {
    const { service, ids } = await setup();
    const reversed = [...ids].reverse();
    const view = await service.reorder('l1', reversed);
    expect(view.path.steps.map((s) => s.id)).toEqual(reversed);
  });

  it.each([
    ['a missing step', (ids: string[]) => ids.slice(1)],
    ['an unknown step', (ids: string[]) => [...ids.slice(1), 'skill-999']],
    ['a duplicate step', (ids: string[]) => [...ids, ids[0] ?? '']],
  ])('rejects %s', async (_, change) => {
    const { service, ids } = await setup();
    await expect(service.reorder('l1', change(ids))).rejects.toThrow(InvalidInputError);
  });

  it('resolves skills by name or id and rejects unknown ones', async () => {
    const { service } = await setup();
    expect(service.resolveSkill('typescript')).toBe(26);
    expect(service.resolveSkill(26)).toBe(26);
    expect(() => service.resolveSkill(9999)).toThrow(InvalidInputError);
  });
});
