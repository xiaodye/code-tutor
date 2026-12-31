import { loadEnv } from './config/env.js';
import { ensureSchema } from './db/bootstrap.js';
import { createDatabaseClient } from './db/client.js';
import { createWorkerRuntime } from './queue/worker-runtime.js';
import { createRedisClient } from './redis/client.js';

const env = loadEnv();
const database = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);

await ensureSchema(database.pool);

const runtime = createWorkerRuntime({
  redisUrl: env.REDIS_URL,
});
await runtime.waitUntilReady();

// 维持空闲 Worker 进程存活直至收到停机信号（待异步记忆蒸馏消费者挂入）
const keepAliveTimer = setInterval(() => {}, 60_000);

console.log('[code-tutor/worker] BullMQ worker runtime ready (awaiting async jobs)');

async function shutdown(signal: string): Promise<void> {
  console.log(`[code-tutor/worker] received ${signal}, shutting down...`);
  clearInterval(keepAliveTimer);
  await Promise.allSettled([runtime.close(), database.close(), redis.close()]);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
