import { createFakeLlmStream, type FakeLlmScriptStep } from '../src/agent/llm-seam.js';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDatabaseClient, type DatabaseClient } from '../src/db/client.js';
import { createRedisClient, type RedisClient } from '../src/redis/client.js';

import type { ResearchServiceDeps } from '../src/services/research.service.js';

export interface IntegrationTestContextOptions {
  labGenTimeoutMs?: number;
  healTimeoutMs?: number;
  searxngBaseUrl?: string;
  researchOptions?: Omit<ResearchServiceDeps, 'searxngBaseUrl'>;
}

export interface IntegrationTestContext {
  app: ReturnType<typeof createApp>;
  database: DatabaseClient;
  redis: RedisClient;
  redisUrl: string;
  fakeLlm: ReturnType<typeof createFakeLlmStream>;
  cleanup: () => Promise<void>;
}

export function createIntegrationTestContext(
  llmScript: FakeLlmScriptStep[] = [],
  options: IntegrationTestContextOptions = {},
): IntegrationTestContext {
  const env = loadEnv();
  const database = createDatabaseClient(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL);
  const fakeLlm = createFakeLlmStream(llmScript);
  const app = createApp({
    database,
    redis,
    llm: fakeLlm,
    labGenTimeoutMs: options.labGenTimeoutMs,
    healTimeoutMs: options.healTimeoutMs,
    searxngBaseUrl: options.searxngBaseUrl,
    researchOptions: options.researchOptions,
  });

  return {
    app,
    database,
    redis,
    redisUrl: env.REDIS_URL,
    fakeLlm,
    async cleanup() {
      await Promise.allSettled([database.close(), redis.close()]);
    },
  };
}
