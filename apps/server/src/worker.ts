import { loadEnv } from './config/env.js';
import { createDatabaseClient } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { createMemoryDistillWorker } from './queue/memory-distill.worker.js';
import { createWorkerRuntime } from './queue/worker-runtime.js';
import { createRedisClient } from './redis/client.js';
import { createLedgerService } from './services/ledger.service.js';

const env = loadEnv();
const database = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);
const ledger = createLedgerService(database);

try {
  await runMigrations(database);
} catch (error) {
  console.error('[code-tutor/worker] Database migrations failed; refusing to start:', error);
  await Promise.allSettled([database.close(), redis.close()]);
  process.exit(1);
}

const runtime = createWorkerRuntime({
  redisUrl: env.REDIS_URL,
});
await runtime.waitUntilReady();

const distillWorker = createMemoryDistillWorker({
  redisUrl: env.REDIS_URL,
  database,
  ledger,
});
await distillWorker.waitUntilReady();

console.log('[code-tutor/worker] BullMQ worker runtime ready (memory distillation active)');

async function shutdown(signal: string): Promise<void> {
  console.log(`[code-tutor/worker] received ${signal}, shutting down...`);
  await Promise.allSettled([
    distillWorker.close(),
    runtime.close(),
    database.close(),
    redis.close(),
  ]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
