import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { defaultPiStreamFn, type PiStreamFnFactory } from './agent/index.js';
import type { DatabaseClient } from './db/client.js';
import { createResolveAuthMiddleware, type AuthVariables } from './middleware/auth.js';
import { noStoreApiResponses } from './middleware/cache-control.js';
import type { RedisClient } from './redis/client.js';
import { createSseEventBus } from './redis/sse-bus.js';
import { createAuthRepository } from './repositories/auth.repository.js';
import { createLessonRepository } from './repositories/lesson.repository.js';
import { createModelConfigRepository } from './repositories/model-config.repository.js';
import {
  createSessionRepository,
  LabNotFoundError,
  SessionNotFoundError,
} from './repositories/session.repository.js';
import { createAuthRoutes } from './routes/auth.js';
import { createHealthRoutes } from './routes/health.js';
import { createLabRoutes } from './routes/labs.js';
import { createMemoryRoutes } from './routes/memory.js';
import { createModelConfigRoutes } from './routes/model-config.js';
import { createSessionRoutes } from './routes/sessions.js';
import { AuthError, createAuthService } from './services/auth.service.js';
import { createHealthService } from './services/health.service.js';
import { createLabService } from './services/lab.service.js';
import { createMemoryService } from './services/memory.service.js';
import { createModelConfigService, ModelConfigError } from './services/model-config.service.js';
import { createResearchService, type ResearchServiceDeps } from './services/research.service.js';
import { createTutorService, TurnNotFoundError } from './services/tutor.service.js';

/** 组装 Hono 应用实例所需的外部基础设施与最外层 LLM/网络 Seam 依赖 */
export interface AppDependencies {
  /** PostgreSQL + Drizzle 客户端 */
  database: DatabaseClient;
  /** Redis 客户端 */
  redis: RedisClient;
  /** 32 字节对称加密主密钥（用于加密存储用户大模型 API Key） */
  encryptionKey: Buffer;
  /** 可选额外允许的 CORS Origin 列表 */
  corsOrigins?: string[];
  /** 可选按业务场景返回 Pi 1.x 原生 StreamFn 的工厂（测试注入 Fake，生产默认使用共享 Models 集合） */
  streamFnFactory?: PiStreamFnFactory;
  /** 可选覆盖课件生成与原地修改单次超时（毫秒，默认 90000） */
  labGenTimeoutMs?: number;
  /** 可选覆盖课件单次自修复超时（毫秒） */
  healTimeoutMs?: number;
  /** 自托管 SearXNG 基础地址 */
  searxngBaseUrl?: string;
  /** 可选联网调研最外层网络边界配置（测试注入本地 HTTP Stub / DNS Lookup） */
  researchOptions?: Omit<ResearchServiceDeps, 'searxngBaseUrl'>;
}

const LOCAL_DEV_ORIGIN_RE = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/;

function resolveCorsOrigin(
  origin: string,
  requestUrl: string,
  configuredOrigins: ReadonlySet<string>,
): string | null {
  if (!origin) return null;
  if (configuredOrigins.has(origin)) return origin;
  if (LOCAL_DEV_ORIGIN_RE.test(origin)) return origin;
  try {
    const reqOrigin = new URL(requestUrl).origin;
    if (origin === reqOrigin) return origin;
  } catch {
    return null;
  }
  return null;
}

/**
 * 组装完整的 WarmTutor 后端 Hono 应用（健康检查、认证、FSRS 图谱、Pi 流式私教与交互课件自修复路由）。
 * @param deps 基础设施客户端与测试接缝配置
 * @returns
 */
export function createApp(deps: AppDependencies) {
  const app = new Hono<{ Variables: AuthVariables }>();
  app.onError((err, c) => {
    if (err instanceof AuthError || err instanceof ModelConfigError) {
      return c.json({ code: err.code, message: err.message }, err.status);
    }
    if (
      err instanceof SessionNotFoundError ||
      err instanceof TurnNotFoundError ||
      err instanceof LabNotFoundError
    ) {
      return c.json({ code: err.code, message: err.message }, 404);
    }
    if (err instanceof HTTPException) {
      const response = err.getResponse();
      return c.newResponse(response.body, response);
    }
    console.error(err);
    return c.text('Internal Server Error', 500);
  });
  const configuredOrigins = new Set(
    (deps.corsOrigins ?? []).map((item) => item.trim()).filter(Boolean),
  );

  app.use(
    '/api/*',
    cors({
      origin: (origin, c) => resolveCorsOrigin(origin, c.req.url, configuredOrigins),
      credentials: true,
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Last-Event-ID', 'Authorization'],
      exposeHeaders: ['X-Turn-Id'],
    }),
  );
  app.use('/api/*', noStoreApiResponses);

  const authRepo = createAuthRepository(deps.database);
  const authService = createAuthService(authRepo);
  const modelConfigRepo = createModelConfigRepository(deps.database);
  const modelConfigService = createModelConfigService(modelConfigRepo, deps.encryptionKey);
  app.use('/api/*', createResolveAuthMiddleware(authService));

  const researchService = createResearchService({
    searxngBaseUrl: deps.searxngBaseUrl ?? 'http://127.0.0.1:8888',
    ...deps.researchOptions,
  });
  const healthService = createHealthService({
    database: deps.database,
    redis: deps.redis,
    researchService,
  });
  const memoryService = createMemoryService(deps.database);
  const lessonRepo = createLessonRepository(deps.database);
  const sessionRepo = createSessionRepository(deps.database);
  const sseBus = createSseEventBus(deps.redis);
  const streamFnFactory: PiStreamFnFactory = deps.streamFnFactory ?? (() => defaultPiStreamFn);
  const labService = createLabService({
    sessionRepo,
    modelConfigService,
    streamFnFactory,
    labGenTimeoutMs: deps.labGenTimeoutMs,
    healTimeoutMs: deps.healTimeoutMs,
  });
  const tutorService = createTutorService({
    sessionRepo,
    modelConfigService,
    lessonRepo,
    labService,
    researchService,
    sseBus,
    streamFnFactory,
  });

  app.route('/api', createHealthRoutes(healthService));
  app.route('/api', createAuthRoutes(authService));
  app.route('/api', createModelConfigRoutes(modelConfigService));
  app.route('/api', createMemoryRoutes(memoryService));
  app.route('/api', createSessionRoutes({ sessionRepo, tutorService, sseBus }));
  app.route('/api', createLabRoutes(labService));

  return app;
}
