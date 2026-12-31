import { createFakePiStream, type FakePiScriptStep } from './fake-pi-stream.js';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDatabaseClient, type DatabaseClient } from '../src/db/client.js';
import { createRedisClient, type RedisClient } from '../src/redis/client.js';
import { parseEncryptionKey } from '../src/security/crypto.js';
import { SESSION_COOKIE_NAME } from '../src/services/auth.service.js';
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
  /**
   * 仅限测试 harness：为兼容既有单用户业务集成测试，自动注册固定测试账号并在
   * `ctx.app.request` 未显式携带 Cookie 时附加该账号 Cookie 与默认加密模型配置。
   * 认证、模型配置与多用户隔离测试必须保持 false。
   */
  defaultAuth?: boolean;
}

export interface TestAuthSession {
  userId: string;
  email: string;
  cookie: string;
}

export interface IntegrationTestContext {
  app: ReturnType<typeof createApp>;
  database: DatabaseClient;
  redis: RedisClient;
  redisUrl: string;
  fakeLlm: ReturnType<typeof createFakePiStream>;
  /** 注册或登录测试用户并返回 Cookie，供受保护接口集成测试使用 */
  authenticate: (email?: string, password?: string) => Promise<TestAuthSession>;
  /** 为指定测试用户保存加密模型配置 */
  configureModel: (
    cookie: string,
    config?: { provider: string; model: string; apiKey?: string; baseUrl?: string },
  ) => Promise<void>;
  /** 便捷请求包装：自动附加认证 Cookie（若已调用 ensureDefaultAuth） */
  cleanup: () => Promise<void>;
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  return match?.[1] ?? '';
}

export function createIntegrationTestContext(
  llmScript: FakePiScriptStep[] = [],
  options: IntegrationTestContextOptions = {},
): IntegrationTestContext {
  const env = loadEnv({
    ...process.env,
    APP_ENCRYPTION_KEY: process.env.APP_ENCRYPTION_KEY || TEST_ENCRYPTION_KEY,
  });
  const database = createDatabaseClient(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL);
  const fakeLlm = createFakePiStream(llmScript);
  const app = createApp({
    database,
    redis,
    encryptionKey: parseEncryptionKey(env.APP_ENCRYPTION_KEY),
    corsOrigins: options.corsOrigins,
    streamFnFactory: fakeLlm.forScene,
    labGenTimeoutMs: options.labGenTimeoutMs,
    healTimeoutMs: options.healTimeoutMs,
    searxngBaseUrl: options.searxngBaseUrl,
    researchOptions: options.researchOptions,
  });

  async function authenticate(
    email = 'tester@example.com',
    password = 'password123',
  ): Promise<TestAuthSession> {
    let res = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (res.status === 409) {
      res = await app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
    }
    if (!res.ok) {
      throw new Error(`Failed to authenticate test user ${email}: HTTP ${res.status}`);
    }
    const body = (await res.json()) as { user: { id: string; email: string } };
    return {
      userId: body.user.id,
      email: body.user.email,
      cookie: `${SESSION_COOKIE_NAME}=${extractSessionCookie(res)}`,
    };
  }

  async function configureModel(
    cookie: string,
    config: { provider: string; model: string; apiKey?: string; baseUrl?: string } = {
      provider: 'openai',
      model: 'gpt-4.1',
      apiKey: 'sk-test-integration-key-1234',
    },
  ): Promise<void> {
    const res = await app.request('/api/model-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(config),
    });
    if (!res.ok) {
      throw new Error(`Failed to configure test model: HTTP ${res.status}`);
    }
  }

  let cachedDefaultAuth: Promise<TestAuthSession> | null = null;
  async function ensureDefaultAuth(): Promise<TestAuthSession> {
    if (!cachedDefaultAuth) {
      cachedDefaultAuth = (async () => {
        const session = await authenticate('legacy-harness@example.com', 'password123');
        await configureModel(session.cookie);
        return session;
      })();
    }
    return cachedDefaultAuth;
  }

  const exposedApp = options.defaultAuth
    ? (Object.create(app, {
        request: {
          value: async (input: Parameters<typeof app.request>[0], requestInit?: RequestInit) => {
            const headers = new Headers(requestInit?.headers);
            if (!headers.has('cookie')) {
              const session = await ensureDefaultAuth();
              headers.set('cookie', session.cookie);
            }
            return app.request(input, { ...requestInit, headers });
          },
        },
      }) as typeof app)
    : app;

  return {
    app: exposedApp,
    database,
    redis,
    redisUrl: env.REDIS_URL,
    fakeLlm,
    authenticate,
    configureModel,
    async cleanup() {
      await Promise.allSettled([database.close(), redis.close()]);
    },
  };
}
