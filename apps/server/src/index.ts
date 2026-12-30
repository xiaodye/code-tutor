import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { ensureSchema } from './db/bootstrap.js';
import { createDatabaseClient } from './db/client.js';
import { createJobService } from './queue/job.service.js';
import { createRedisClient } from './redis/client.js';
import { createSourceRepository } from './repositories/source.repository.js';

const env = loadEnv();
const database = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);

await ensureSchema(database.pool).catch((err: unknown) => {
  console.error('[code-tutor/server] Failed to bootstrap PostgreSQL schema:', err);
});

const sourceRepo = createSourceRepository(database);
const jobService = createJobService({
  redisUrl: env.REDIS_URL,
  redis,
  sourceRepo,
});

const app = createApp({
  database,
  redis,
  redisUrl: env.REDIS_URL,
  healTimeoutMs: env.LAB_HEAL_TIMEOUT_MS,
  jobService,
});

const server = serve(
  {
    fetch: app.fetch,
    hostname: env.SERVER_HOST,
    port: env.SERVER_PORT,
  },
  (info) => {
    console.log(`[code-tutor/server] listening on http://${info.address}:${info.port}`);
  },
);

async function shutdown(signal: string) {
  console.log(`[code-tutor/server] received ${signal}, shutting down...`);
  server.close();
  await Promise.allSettled([jobService.close(), database.close(), redis.close()]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
