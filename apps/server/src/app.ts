import type { LlmStreamPort } from '@code-tutor/shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { DatabaseClient } from './db/client.js';
import type { RedisClient } from './redis/client.js';
import { createHealthRoutes } from './routes/health.js';
import { createMemoryRoutes } from './routes/memory.js';
import { createHealthService } from './services/health.service.js';
import { createMemoryService } from './services/memory.service.js';

/** 组装 Hono 应用实例所需的外部基础设施与最外层 LLM Seam 依赖 */
export interface AppDependencies {
  /** PostgreSQL + Drizzle 客户端 */
  database: DatabaseClient;
  /** Redis 客户端 */
  redis: RedisClient;
  /** 可选最外层 LLM 流式调用端口（集成测试中注入 Fake Stream） */
  llm?: LlmStreamPort;
}

/**
 * 组装完整的 CodeTutor 后端 Hono 应用（含 CORS、健康检查与 FSRS 知识图谱路由）。
 */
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
  const memoryService = createMemoryService(deps.database);

  app.route('/api', createHealthRoutes(healthService));
  app.route('/api', createMemoryRoutes(memoryService));

  return app;
}
