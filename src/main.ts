import { pino } from 'pino';

import { compose } from './composition.js';
import { loadConfig } from './config.js';
import { buildApp } from './http/app.js';
import { loadCatalog } from './infra/catalog-loader.js';
import { SqliteLearnerRepository } from './infra/db/sqlite-learner-repository.js';

const config = loadConfig();
const catalog = await loadCatalog(config.DATA_DIR);
const repository = new SqliteLearnerRepository(config.DATABASE_PATH);

const logger = pino({
  level: config.LOG_LEVEL,
  redact: ['req.headers.authorization', 'req.headers["x-api-key"]', '*.apiKey'],
});
const app = await buildApp(compose(config, catalog, repository, logger), {
  loggerInstance: logger,
});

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
