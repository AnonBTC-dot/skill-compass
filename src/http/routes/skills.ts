import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { SkillGraph } from '../../domain/skill-graph.js';

const SkillDto = z.object({
  id: z.number().int(),
  name: z.string(),
  parentId: z.number().int().nullable(),
});

export interface SkillRoutesOptions {
  readonly graph: SkillGraph;
}

export const skillRoutes: FastifyPluginAsyncZod<SkillRoutesOptions> = (app, { graph }) => {
  app.get(
    '/skills',
    {
      schema: {
        tags: ['skills'],
        summary: 'List the skill graph, optionally filtered by name',
        querystring: z.object({ q: z.string().min(1).optional() }),
        response: { 200: z.array(SkillDto).readonly() },
      },
    },
    (request) => (request.query.q === undefined ? graph.all() : graph.search(request.query.q)),
  );
  return Promise.resolve();
};
