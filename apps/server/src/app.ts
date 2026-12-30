import type { LlmStreamPort } from '@code-tutor/shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { DatabaseClient } from './db/client.js';
import type { RedisClient } from './redis/client.js';
import { createHealthRoutes } from './routes/health.js';
import { createHealthService } from './services/health.service.js';

export interface AppDependencies {
  database: DatabaseClient;
  redis: RedisClient;
  llm?: LlmStreamPort;
}

export function createApp(deps: AppDependencies) {
  const app = new Hono();

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Last-Event-ID', 'Authorization'],
    }),
  );

  const healthService = createHealthService({
    database: deps.database,
    redis: deps.redis,
  });

  app.route('/api', createHealthRoutes(healthService));

  return app;
}
