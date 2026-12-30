import { loadEnv } from './config/env.js';
import { ensureSchema } from './db/bootstrap.js';
import { createDatabaseClient } from './db/client.js';
import { createSourceImportWorker } from './queue/source-import.worker.js';
import { createRedisClient } from './redis/client.js';
import { createSourceRepository } from './repositories/source.repository.js';

const env = loadEnv();
const database = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);

await ensureSchema(database.pool);

const sourceRepo = createSourceRepository(database);
const runtime = createSourceImportWorker({
  redisUrl: env.REDIS_URL,
  redis,
  sourceRepo,
  cacheDir: env.SOURCE_CACHE_DIR,
});

console.log(
  `[code-tutor/worker] BullMQ source-import worker listening (cacheDir=${env.SOURCE_CACHE_DIR})`,
);

async function shutdown(signal: string): Promise<void> {
  console.log(`[code-tutor/worker] received ${signal}, shutting down...`);
  await runtime.close();
  await Promise.allSettled([database.close(), redis.close()]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
