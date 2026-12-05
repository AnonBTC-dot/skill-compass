import { fileURLToPath } from 'node:url';

import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

import { InvalidInputError, NotFoundError } from '../application/errors.js';
import type { AgentService } from '../application/agent/agent-service.js';
import type { ResilientLlm } from '../application/agent/resilient-llm.js';
import type { LearnerService } from '../application/learner-service.js';
import { agentRoutes } from './routes/agent.js';
import { catalogRoutes } from './routes/catalog.js';
import { learnerRoutes } from './routes/learners.js';

export interface AppDependencies {
  readonly service: LearnerService;
  readonly agent: AgentService;
  readonly llm: ResilientLlm;
  readonly model: string;
  readonly allowFaultHeader: boolean;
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

  app.setErrorHandler((error, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({ error: 'ValidationError', message: error.message });
    }
    if (error instanceof NotFoundError) {
      return reply.code(404).send({ error: error.name, message: error.message });
    }
    if (error instanceof InvalidInputError) {
      return reply.code(400).send({ error: error.name, message: error.message });
    }
    if (isClientError(error)) {
      return reply.code(error.statusCode).send({ error: error.name, message: error.message });
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send({ error: 'InternalError', message: 'Something went wrong' });
  });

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
  // The demo UI: static files that only call the public API.
  await app.register(fastifyStatic, {
    root: fileURLToPath(new URL('../../public/', import.meta.url)),
  });

  app.get(
    '/health',
    {
      schema: {
        tags: ['ops'],
        response: { 200: z.object({ status: z.literal('ok'), skills: z.number().int() }) },
      },
    },
    () => ({ status: 'ok' as const, skills: deps.service.catalog.graph.size }),
  );

  await app.register(catalogRoutes, { prefix: '/api', catalog: deps.service.catalog });
  await app.register(learnerRoutes, { prefix: '/api', service: deps.service });
  await app.register(agentRoutes, {
    prefix: '/api',
    agent: deps.agent,
    catalog: deps.service.catalog,
    llm: deps.llm,
    model: deps.model,
    allowFaultHeader: deps.allowFaultHeader,
  });

  return app;
}

/** Fastify's own 4xx errors (malformed JSON, empty body, unsupported media type, body too large). */
function isClientError(error: unknown): error is Error & { statusCode: number } {
  return (
    error instanceof Error &&
    'statusCode' in error &&
    typeof error.statusCode === 'number' &&
    error.statusCode >= 400 &&
    error.statusCode < 500
  );
}
