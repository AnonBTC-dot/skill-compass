import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import type { GapContext } from '../domain/gap-analysis.js';
import type { Role } from '../domain/role.js';
import type { SkillGraph, SkillId } from '../domain/skill-graph.js';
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

/** Loads the skill graph, role catalog and skill families from a data directory. */
export async function loadCatalog(dataDir: string): Promise<GapContext> {
  const read = async (file: string): Promise<unknown> =>
    JSON.parse(await readFile(join(dataDir, file), 'utf8'));
  const graph = parseSkillGraph(await read('skills.json'));
  return {
    graph,
    roles: parseRoles(await read('roles.json'), graph),
    families: parseFamilies(await read('skill-families.json'), graph),
  };
}

function requireSkill(graph: SkillGraph, name: string, where: string): SkillId {
  const skill = graph.findByName(name);
  if (skill === undefined) throw new CatalogError(`Unknown skill "${name}" in ${where}`);
  return skill.id;
}
