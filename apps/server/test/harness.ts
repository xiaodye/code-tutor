import { createFakeLlmStream, type FakeLlmScriptStep } from '../src/agent/llm-seam.js';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDatabaseClient, type DatabaseClient } from '../src/db/client.js';
import { createRedisClient, type RedisClient } from '../src/redis/client.js';
import { parseEncryptionKey } from '../src/security/crypto.js';
import type { ResearchServiceDeps } from '../src/services/research.service.js';

/** 集成测试专用固定 32 字节 hex 主密钥 */
export const TEST_ENCRYPTION_KEY =
  '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';

export interface IntegrationTestContextOptions {
  labGenTimeoutMs?: number;
  healTimeoutMs?: number;
  searxngBaseUrl?: string;
  corsOrigins?: string[];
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
  const env = loadEnv({
    ...process.env,
    APP_ENCRYPTION_KEY: process.env.APP_ENCRYPTION_KEY || TEST_ENCRYPTION_KEY,
  });
  const database = createDatabaseClient(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL);
  const fakeLlm = createFakeLlmStream(llmScript);
  const app = createApp({
    database,
    redis,
    encryptionKey: parseEncryptionKey(env.APP_ENCRYPTION_KEY),
    corsOrigins: options.corsOrigins,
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
