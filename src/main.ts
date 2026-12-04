import { LearnerService } from './application/learner-service.js';
import { loadConfig } from './config.js';
import { buildApp } from './http/app.js';
import { loadCatalog } from './infra/catalog-loader.js';
import { SqliteLearnerRepository } from './infra/db/sqlite-learner-repository.js';

const config = loadConfig();
const catalog = await loadCatalog(config.DATA_DIR);
const repository = new SqliteLearnerRepository(config.DATABASE_PATH);
const service = new LearnerService({ repository, catalog });

const app = await buildApp(
  { service },
  {
    logger: {
      level: config.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers["x-api-key"]'],
    },
  },
);

app.addHook('onClose', () => {
  repository.close();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ host: config.HOST, port: config.PORT });
