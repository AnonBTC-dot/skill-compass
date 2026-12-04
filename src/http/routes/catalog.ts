import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { GapContext } from '../../domain/gap-analysis.js';

const SkillDto = z.object({
  id: z.number().int(),
  name: z.string(),
  parentId: z.number().int().nullable(),
});

export interface CatalogRoutesOptions {
  readonly catalog: GapContext;
}

export const catalogRoutes: FastifyPluginAsyncZod<CatalogRoutesOptions> = (app, { catalog }) => {
  app.get(
    '/skills',
    {
      schema: {
        tags: ['catalog'],
        summary: 'List the skill graph, optionally filtered by name',
        querystring: z.object({ q: z.string().min(1).optional() }),
        response: { 200: z.array(SkillDto).readonly() },
      },
    },
    (request) =>
      request.query.q === undefined ? catalog.graph.all() : catalog.graph.search(request.query.q),
  );

  app.get(
    '/roles',
    {
      schema: {
        tags: ['catalog'],
        summary: 'Target roles and the skill levels they need',
        response: {
          200: z.array(
            z.object({
              id: z.string(),
              title: z.string(),
              skills: z.array(z.object({ id: z.number(), name: z.string(), level: z.number() })),
            }),
          ),
        },
      },
    },
    () =>
      [...catalog.roles.values()].map((role) => ({
        id: role.id,
        title: role.title,
        skills: role.requirements.map((r) => ({
          id: r.skillId,
          name: catalog.graph.get(r.skillId)?.name ?? '',
          level: r.level,
        })),
      })),
  );

  return Promise.resolve();
};
