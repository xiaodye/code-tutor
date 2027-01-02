import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { parseEncryptionKey } from '../security/crypto.js';

/** 本地默认 PostgreSQL 连接地址 */
export const DEFAULT_DATABASE_URL = 'postgresql://warm-tutor:warm-tutor@127.0.0.1:5433/warm-tutor';
/** 本地默认 Redis 连接地址 */
export const DEFAULT_REDIS_URL = 'redis://127.0.0.1:6380';
/** 本地默认自托管 SearXNG 服务地址 */
export const DEFAULT_SEARXNG_BASE_URL = 'http://127.0.0.1:8888';

const EnvSchema = z.object({
  /** PostgreSQL 主库连接串 */
  DATABASE_URL: z.string().min(1).default(DEFAULT_DATABASE_URL),
  /** Redis 连接串（用于 SSE Stream 与 BullMQ 异步任务队列） */
  REDIS_URL: z.string().min(1).default(DEFAULT_REDIS_URL),
  /** 自托管 SearXNG 元搜索引擎基础 URL */
  SEARXNG_BASE_URL: z.string().url().default(DEFAULT_SEARXNG_BASE_URL),
  /** 后端 HTTP 服务监听端口 */
  SERVER_PORT: z.coerce.number().int().positive().default(3001),
  /** 后端 HTTP 服务绑定地址 */
  SERVER_HOST: z.string().min(1).default('127.0.0.1'),
  /** 课件生成与重新生成独立子调用超时上限（毫秒，默认 90000） */
  LAB_GEN_TIMEOUT_MS: z.coerce.number().int().positive().default(90_000),
  /** 课件单次自动修复超时上限（毫秒） */
  LAB_HEAL_TIMEOUT_MS: z.coerce.number().int().positive().default(25_000),
  /** 对称加密主密钥（必填，32 字节 64 位 hex 或标准 base64，所有环境启动强制校验） */
  APP_ENCRYPTION_KEY: z
    .string()
    .min(1, 'APP_ENCRYPTION_KEY is required')
    .superRefine((val, ctx) => {
      try {
        parseEncryptionKey(val);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : 'Invalid APP_ENCRYPTION_KEY',
        });
      }
    }),
  /** 可选额外允许的 CORS Origin 列表（英文逗号分隔；默认仅放行同源与本地开发端口） */
  CORS_ORIGINS: z.string().optional(),
});

/** 后端环境变量解析结果类型 */
export type ServerEnv = z.infer<typeof EnvSchema>;

function loadRootEnvFileIfPresent(): void {
  if (typeof process.loadEnvFile !== 'function') return;
  const candidates = [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

/**
 * 读取并校验后端运行时环境变量。
 * @param raw 可选环境变量字典（省略时读取 process.env 并自动探测根目录 .env）
 * @returns
 */
export function loadEnv(raw?: Record<string, string | undefined>): ServerEnv {
  if (!raw) {
    loadRootEnvFileIfPresent();
  }
  return EnvSchema.parse(raw ?? process.env);
}
