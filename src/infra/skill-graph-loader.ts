import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { SkillGraph } from '../domain/skill-graph.js';

const RawSkillSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  parent_id: z.number().int().positive().nullable(),
});

/** Validates the starter-kit JSON shape and maps it to the domain model. */
export function parseSkillGraph(json: unknown): SkillGraph {
  const raw = z.array(RawSkillSchema).parse(json);
  return SkillGraph.from(raw.map(({ id, name, parent_id }) => ({ id, name, parentId: parent_id })));
}

export async function loadSkillGraph(path: string): Promise<SkillGraph> {
  const text = await readFile(path, 'utf8');
  return parseSkillGraph(JSON.parse(text));
}
