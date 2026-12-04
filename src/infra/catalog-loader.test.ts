import { describe, expect, it } from 'vitest';

import { CatalogError, loadCatalog, parseFamilies, parseRoles } from './catalog-loader.js';
import { parseSkillGraph } from './skill-graph-loader.js';

const graph = parseSkillGraph([
  { id: 7, name: 'JavaScript', parent_id: null },
  { id: 33, name: 'Node.js', parent_id: 7 },
]);

describe('catalog loader', () => {
  it('loads the real data files consistently', async () => {
    const catalog = await loadCatalog('data');
    expect(catalog.graph.size).toBe(100);
    expect(catalog.roles.size).toBeGreaterThanOrEqual(8);
    expect(catalog.families.length).toBeGreaterThan(5);
  });

  it('resolves role skill names to ids', () => {
    const roles = parseRoles([{ id: 'node', title: 'Node dev', skills: { 'node.js': 4 } }], graph);
    expect(roles.get('node')?.requirements).toEqual([{ skillId: 33, level: 4 }]);
  });

  it('fails fast on unknown skills', () => {
    expect(() => parseRoles([{ id: 'x', title: 'X', skills: { Cobol: 3 } }], graph)).toThrow(
      CatalogError,
    );
    expect(() => parseFamilies([['JavaScript', 'Cobol']], graph)).toThrow(/Cobol/);
  });

  it('rejects invalid levels', () => {
    expect(() => parseRoles([{ id: 'x', title: 'X', skills: { 'Node.js': 7 } }], graph)).toThrow();
  });
});
