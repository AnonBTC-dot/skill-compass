import { describe, expect, it } from 'vitest';

import { SkillGraph, SkillGraphError, type Skill } from './skill-graph.js';

const skills: Skill[] = [
  { id: 7, name: 'JavaScript', parentId: null },
  { id: 26, name: 'TypeScript', parentId: 7 },
  { id: 33, name: 'Node.js', parentId: 7 },
  { id: 113, name: 'Next.js', parentId: 33 },
  { id: 92, name: 'SQL', parentId: null },
];

describe('SkillGraph', () => {
  const graph = SkillGraph.from(skills);

  it('finds skills by name regardless of case and whitespace', () => {
    expect(graph.findByName('  node.JS ')?.id).toBe(33);
    expect(graph.findByName('Rust')).toBeUndefined();
  });

  it('walks ancestors from parent to root', () => {
    expect(graph.ancestorsOf(113).map((s) => s.name)).toEqual(['Node.js', 'JavaScript']);
    expect(graph.ancestorsOf(92)).toEqual([]);
  });

  it('lists children', () => {
    expect(graph.childrenOf(7).map((s) => s.id)).toEqual([26, 33]);
    expect(graph.childrenOf(92)).toEqual([]);
  });

  it('searches by substring', () => {
    expect(graph.search('js').map((s) => s.name)).toEqual(['Node.js', 'Next.js']);
  });

  it('rejects duplicate ids', () => {
    expect(() => SkillGraph.from([...skills, { id: 7, name: 'Dup', parentId: null }])).toThrow(
      SkillGraphError,
    );
  });

  it('rejects dangling parents', () => {
    expect(() => SkillGraph.from([{ id: 1, name: 'Orphan', parentId: 999 }])).toThrow(
      /unknown parent/,
    );
  });

  it('rejects cycles', () => {
    expect(() =>
      SkillGraph.from([
        { id: 1, name: 'A', parentId: 2 },
        { id: 2, name: 'B', parentId: 1 },
      ]),
    ).toThrow(/Cycle/);
  });
});
