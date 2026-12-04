import { loadConfig } from './config.js';
import { buildApp } from './http/app.js';
import { loadSkillGraph } from './infra/skill-graph-loader.js';

const config = loadConfig();
const graph = await loadSkillGraph(config.SKILL_GRAPH_PATH);

const app = await buildApp(
  { graph },
  {
    logger: {
      level: config.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers["x-api-key"]'],
    },
  },
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ host: config.HOST, port: config.PORT });
