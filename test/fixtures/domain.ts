import type { Catalog } from '../../src/application/catalog.js';
import { NO_OVERRIDES, type Profile } from '../../src/domain/profile.js';
import type { Role } from '../../src/domain/role.js';
import { SkillGraph } from '../../src/domain/skill-graph.js';

export const graph = SkillGraph.from([
  { id: 7, name: 'JavaScript', parentId: null },
  { id: 26, name: 'TypeScript', parentId: 7 },
  { id: 33, name: 'Node.js', parentId: 7 },
  { id: 9, name: 'React.js', parentId: 7 },
  { id: 10, name: 'Vue.js', parentId: 7 },
  { id: 113, name: 'Next.js', parentId: 33 },
  { id: 92, name: 'SQL', parentId: null },
  { id: 14, name: 'PostgreSQL', parentId: 92 },
  { id: 5, name: 'MySQL', parentId: 92 },
  { id: 13, name: 'Docker', parentId: null },
  { id: 75, name: 'Python', parentId: null },
]);

export const fullstack: Role = {
  id: 'fullstack',
  title: 'Full-stack developer',
  requirements: [
    { skillId: 9, level: 4 },
    { skillId: 113, level: 3 },
    { skillId: 14, level: 3 },
    { skillId: 26, level: 3 },
  ],
};

export const ctx: Catalog = {
  graph,
  roles: new Map([[fullstack.id, fullstack]]),
  families: [
    [9, 10],
    [14, 5],
    [7, 75],
  ],
  guides: new Map([
    [
      26,
      {
        docsUrl: 'https://www.typescriptlang.org/docs/',
        topics: [
          'Types',
          'Interfaces',
          'Unions',
          'Generics',
          'tsconfig',
          'Utility types',
          'Mapped types',
          'Declarations',
        ],
      },
    ],
  ]),
};

export function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'p1',
    name: 'Ada',
    experienceYears: 0,
    skills: [],
    goal: { kind: 'role', roleId: 'fullstack' },
    overrides: NO_OVERRIDES,
    minutesPerDay: 60,
    ...overrides,
  };
}
