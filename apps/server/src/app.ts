import type { LlmStreamPort } from '@code-tutor/shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { DatabaseClient } from './db/client.js';
import type { RedisClient } from './redis/client.js';
import { createSseEventBus } from './redis/sse-bus.js';
import { createLessonRepository } from './repositories/lesson.repository.js';
import { createMemoryRepository } from './repositories/memory.repository.js';
import { createSessionRepository } from './repositories/session.repository.js';
import { createHealthRoutes } from './routes/health.js';
import { createLabRoutes } from './routes/labs.js';
import { createMemoryRoutes } from './routes/memory.js';
import { createObservabilityRoutes } from './routes/observability.js';
import { createSessionRoutes } from './routes/sessions.js';
import { createHealthService } from './services/health.service.js';
import { createLabService } from './services/lab.service.js';
import { createLedgerService } from './services/ledger.service.js';
import { createMemoryService } from './services/memory.service.js';
import { createResearchService, type ResearchServiceDeps } from './services/research.service.js';
import { createTutorService } from './services/tutor.service.js';

/** 组装 Hono 应用实例所需的外部基础设施与最外层 LLM/网络 Seam 依赖 */
export interface AppDependencies {
  /** PostgreSQL + Drizzle 客户端 */
  database: DatabaseClient;
  /** Redis 客户端 */
  redis: RedisClient;
  /** 可选最外层 LLM 流式调用端口（集成测试中注入 Fake Stream） */
  llm?: LlmStreamPort;
  /** 可选覆盖课件生成与原地修改单次超时（毫秒，默认 90000） */
  labGenTimeoutMs?: number;
  /** 可选覆盖课件单次自修复超时（毫秒） */
  healTimeoutMs?: number;
  /** 自托管 SearXNG 基础地址 */
  searxngBaseUrl?: string;
  /** 可选联网调研最外层网络边界配置（测试注入本地 HTTP Stub / DNS Lookup） */
  researchOptions?: Omit<ResearchServiceDeps, 'searxngBaseUrl'>;
}

/**
 * 组装完整的 CodeTutor 后端 Hono 应用（健康检查、FSRS 图谱、Pi 流式私教与交互课件自修复路由）。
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

  const researchService = createResearchService({
    searxngBaseUrl: deps.searxngBaseUrl ?? 'http://127.0.0.1:8888',
    ...deps.researchOptions,
  });
  const healthService = createHealthService({
    database: deps.database,
    redis: deps.redis,
    researchService,
  });
  const memoryRepo = createMemoryRepository(deps.database);
  const memoryService = createMemoryService(deps.database);
  const lessonRepo = createLessonRepository(deps.database);
  const ledgerService = createLedgerService(deps.database);
  const sessionRepo = createSessionRepository(deps.database);
  const sseBus = createSseEventBus(deps.redis);
  const labService = createLabService({
    sessionRepo,
    ledgerService,
    llm: deps.llm,
    labGenTimeoutMs: deps.labGenTimeoutMs,
    healTimeoutMs: deps.healTimeoutMs,
  });
  const tutorService = createTutorService({
    sessionRepo,
    lessonRepo,
    ledgerService,
    memoryRepo,
    labService,
    researchService,
    sseBus,
    llm: deps.llm,
  });

  app.route('/api', createHealthRoutes(healthService));
  app.route('/api', createMemoryRoutes(memoryService));
  app.route('/api', createSessionRoutes({ sessionRepo, tutorService, sseBus }));
  app.route('/api', createLabRoutes(labService));
  app.route('/api', createObservabilityRoutes(ledgerService));

  return app;
}
