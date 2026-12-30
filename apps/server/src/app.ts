import type { LlmStreamPort } from '@code-tutor/shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { DEFAULT_REDIS_URL } from './config/env.js';
import type { DatabaseClient } from './db/client.js';
import { createJobService, type JobService } from './queue/job.service.js';
import type { RedisClient } from './redis/client.js';
import { createSseEventBus } from './redis/sse-bus.js';
import { createMemoryRepository } from './repositories/memory.repository.js';
import { createSessionRepository } from './repositories/session.repository.js';
import { createSourceRepository } from './repositories/source.repository.js';
import { createHealthRoutes } from './routes/health.js';
import { createLabRoutes } from './routes/labs.js';
import { createMemoryRoutes } from './routes/memory.js';
import { createSessionRoutes } from './routes/sessions.js';
import { createSourceRoutes } from './routes/sources.js';
import { createAstOutlineService } from './services/ast-outline.service.js';
import { createHealthService } from './services/health.service.js';
import { createLabService } from './services/lab.service.js';
import { createMemoryService } from './services/memory.service.js';
import { createSourceService } from './services/source.service.js';
import { createTutorService } from './services/tutor.service.js';

/** 组装 Hono 应用实例所需的外部基础设施与最外层 LLM Seam 依赖 */
export interface AppDependencies {
  /** PostgreSQL + Drizzle 客户端 */
  database: DatabaseClient;
  /** Redis 客户端 */
  redis: RedisClient;
  /** Redis 连接串（供 BullMQ 异步任务队列使用） */
  redisUrl?: string;
  /** 可选最外层 LLM 流式调用端口（集成测试中注入 Fake Stream） */
  llm?: LlmStreamPort;
  /** 可选覆盖课件单次自修复超时（毫秒） */
  healTimeoutMs?: number;
  /** 可选注入已创建的 BullMQ JobService（便于测试隔离队列与统一关闭） */
  jobService?: JobService;
}

/**
 * 组装完整的 CodeTutor 后端 Hono 应用（健康检查、FSRS 图谱、Pi 流式私教、交互课件自修复与源码 AST 路由）。
 * @param deps 基础设施客户端与测试接缝配置
 * @returns
 */
export function createApp(deps: AppDependencies) {
  const app = new Hono();

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Last-Event-ID', 'Authorization'],
      exposeHeaders: ['X-Turn-Id'],
    }),
  );

  const healthService = createHealthService({
    database: deps.database,
    redis: deps.redis,
  });
  const memoryRepo = createMemoryRepository(deps.database);
  const memoryService = createMemoryService(deps.database);
  const sessionRepo = createSessionRepository(deps.database);
  const sourceRepo = createSourceRepository(deps.database);
  const sseBus = createSseEventBus(deps.redis);
  const astOutline = createAstOutlineService(deps.redis);
  const sourceService = createSourceService({ sourceRepo, astOutline });
  const labService = createLabService({
    sessionRepo,
    llm: deps.llm,
    healTimeoutMs: deps.healTimeoutMs,
  });
  const tutorService = createTutorService({
    sessionRepo,
    memoryRepo,
    labService,
    sourceService,
    sseBus,
    llm: deps.llm,
  });
  const jobService =
    deps.jobService ??
    createJobService({
      redisUrl: deps.redisUrl ?? DEFAULT_REDIS_URL,
      redis: deps.redis,
      sourceRepo,
    });

  app.route('/api', createHealthRoutes(healthService));
  app.route('/api', createMemoryRoutes(memoryService));
  app.route('/api', createSessionRoutes({ sessionRepo, tutorService, sseBus }));
  app.route('/api', createLabRoutes(labService));
  app.route('/api', createSourceRoutes({ sourceService, jobService }));

  return app;
}
