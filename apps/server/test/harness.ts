import { createFakeLlmStream, type FakeLlmScriptStep } from '../src/agent/llm-seam.js';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDatabaseClient, type DatabaseClient } from '../src/db/client.js';
import { createRedisClient, type RedisClient } from '../src/redis/client.js';

export interface IntegrationTestContext {
  app: ReturnType<typeof createApp>;
  database: DatabaseClient;
  redis: RedisClient;
  fakeLlm: ReturnType<typeof createFakeLlmStream>;
  cleanup: () => Promise<void>;
}

export function createIntegrationTestContext(
  llmScript: FakeLlmScriptStep[] = [],
): IntegrationTestContext {
  const env = loadEnv();
  const database = createDatabaseClient(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL);
  const fakeLlm = createFakeLlmStream(llmScript);
  const app = createApp({ database, redis, llm: fakeLlm });

  return {
    app,
    database,
    redis,
    fakeLlm,
    async cleanup() {
      await Promise.allSettled([database.close(), redis.close()]);
    },
  };
}
