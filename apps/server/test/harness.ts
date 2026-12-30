import { createFakeLlmStream, type FakeLlmScriptStep } from '../src/agent/llm-seam.js';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDatabaseClient, type DatabaseClient } from '../src/db/client.js';
import { createJobService, type JobService } from '../src/queue/job.service.js';
import { createRedisClient, type RedisClient } from '../src/redis/client.js';
import { createSourceRepository } from '../src/repositories/source.repository.js';

export interface IntegrationTestContextOptions {
  healTimeoutMs?: number;
  queueName?: string;
  deadLetterQueueName?: string;
  allowLocalFileGit?: boolean;
  retryOptions?: {
    attempts?: number;
    backoffDelayMs?: number;
  };
}

export interface IntegrationTestContext {
  app: ReturnType<typeof createApp>;
  database: DatabaseClient;
  redis: RedisClient;
  redisUrl: string;
  jobService: JobService;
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
  const sourceRepo = createSourceRepository(database);
  const jobService = createJobService({
    redisUrl: env.REDIS_URL,
    redis,
    sourceRepo,
    queueName: options.queueName,
    deadLetterQueueName: options.deadLetterQueueName,
    allowLocalFileGit: options.allowLocalFileGit,
    retryOptions: options.retryOptions,
  });
  const app = createApp({
    database,
    redis,
    redisUrl: env.REDIS_URL,
    llm: fakeLlm,
    healTimeoutMs: options.healTimeoutMs,
    jobService,
  });

  return {
    app,
    database,
    redis,
    redisUrl: env.REDIS_URL,
    jobService,
    fakeLlm,
    async cleanup() {
      await Promise.allSettled([jobService.close(), database.close(), redis.close()]);
    },
  };
}
