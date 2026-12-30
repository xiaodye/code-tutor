import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';

/** 本地默认 PostgreSQL 连接地址 */
export const DEFAULT_DATABASE_URL = 'postgresql://codetutor:codetutor@127.0.0.1:5433/codetutor';
/** 本地默认 Redis 连接地址 */
export const DEFAULT_REDIS_URL = 'redis://127.0.0.1:6380';
/** 默认受控 GitHub 仓库浅克隆缓存目录 */
export const DEFAULT_SOURCE_CACHE_DIR = join(tmpdir(), 'codetutor-repo-cache');

const EnvSchema = z.object({
  /** PostgreSQL 主库连接串 */
  DATABASE_URL: z.string().min(1).default(DEFAULT_DATABASE_URL),
  /** Redis 连接串（用于 SSE Stream、AST 缓存与 BullMQ 队列） */
  REDIS_URL: z.string().min(1).default(DEFAULT_REDIS_URL),
  /** 后端 HTTP 服务监听端口 */
  SERVER_PORT: z.coerce.number().int().positive().default(3001),
  /** 后端 HTTP 服务绑定地址 */
  SERVER_HOST: z.string().min(1).default('127.0.0.1'),
  /** 受控 GitHub 浅克隆仓库本地缓存目录 */
  SOURCE_CACHE_DIR: z.string().min(1).default(DEFAULT_SOURCE_CACHE_DIR),
  /** 课件单次自动修复超时上限（毫秒） */
  LAB_HEAL_TIMEOUT_MS: z.coerce.number().int().positive().default(25_000),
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
