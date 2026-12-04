import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { SkillGraph } from '../domain/skill-graph.js';
import { skillRoutes } from './routes/skills.js';

export interface AppDependencies {
  readonly graph: SkillGraph;
}

/**
 * Composition root for the HTTP layer. Takes its dependencies as arguments so tests can
 * build an app with fakes and drive it with `app.inject()` without opening a port.
 */
export async function buildApp(
  deps: AppDependencies,
  options: FastifyServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify(options).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'skill-compass',
        description: 'Personal learning paths from your current skills to your goal.',
        version: '0.1.0',
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.get(
    '/health',
    {
      schema: {
        tags: ['ops'],
        response: { 200: z.object({ status: z.literal('ok'), skills: z.number().int() }) },
      },
    },
    () => ({ status: 'ok' as const, skills: deps.graph.size }),
  );

  await app.register(skillRoutes, { prefix: '/api', graph: deps.graph });

  return app;
}
