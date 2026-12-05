import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import type { Catalog } from '../application/catalog.js';
import type { Role } from '../domain/role.js';
import type { SkillGraph, SkillId } from '../domain/skill-graph.js';
import type { StudyGuide } from '../domain/study.js';
import { parseSkillGraph } from './skill-graph-loader.js';

const LevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);

const RolesSchema = z.array(
  z.object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    title: z.string().min(1),
    skills: z.record(z.string(), LevelSchema),
  }),
);

const FamiliesSchema = z.array(z.array(z.string()).min(2));

const GuidesSchema = z.record(
  z.string(),
  z.object({
    docs: z.url({ protocol: /^https$/ }),
    // Eight unique topics: enough for every level to get at least one (see topicLevel).
    topics: z
      .array(z.string().min(1))
      .length(8)
      .refine((t) => new Set(t).size === t.length, 'Topic titles must be unique'),
  }),
);

export class CatalogError extends Error {
  override readonly name = 'CatalogError';
}

/** Resolves skill names in the role catalog against the graph; a typo fails at startup. */
export function parseRoles(json: unknown, graph: SkillGraph): Map<string, Role> {
  const roles = new Map<string, Role>();
  for (const raw of RolesSchema.parse(json)) {
    const requirements = Object.entries(raw.skills).map(([name, level]) => ({
      skillId: requireSkill(graph, name, `role "${raw.id}"`),
      level,
    }));
    roles.set(raw.id, { id: raw.id, title: raw.title, requirements });
  }
  return roles;
}

export function parseFamilies(json: unknown, graph: SkillGraph): SkillId[][] {
  return FamiliesSchema.parse(json).map((family) =>
    family.map((name) => requireSkill(graph, name, 'skill families')),
  );
}

/** Study guides keyed by skill name in the file; every name must exist in the graph. */
export function parseGuides(json: unknown, graph: SkillGraph): Map<SkillId, StudyGuide> {
  return new Map(
    Object.entries(GuidesSchema.parse(json)).map(([name, g]) => [
      requireSkill(graph, name, 'study guides'),
      { docsUrl: g.docs, topics: g.topics },
    ]),
  );
}

/** Loads the skill graph, roles, skill families and study guides from a data directory. */
export async function loadCatalog(dataDir: string): Promise<Catalog> {
  const read = async (file: string): Promise<unknown> =>
    JSON.parse(await readFile(join(dataDir, file), 'utf8'));
  const graph = parseSkillGraph(await read('skills.json'));
  return {
    graph,
    roles: parseRoles(await read('roles.json'), graph),
    families: parseFamilies(await read('skill-families.json'), graph),
    guides: parseGuides(await read('study-guides.json'), graph),
  };
}

function requireSkill(graph: SkillGraph, name: string, where: string): SkillId {
  const skill = graph.findByName(name);
  if (skill === undefined) throw new CatalogError(`Unknown skill "${name}" in ${where}`);
  return skill.id;
}
