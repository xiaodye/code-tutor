import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

export const DEFAULT_DATABASE_URL = 'postgresql://codetutor:codetutor@127.0.0.1:5433/codetutor';
export const DEFAULT_REDIS_URL = 'redis://127.0.0.1:6380';

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1).default(DEFAULT_DATABASE_URL),
  REDIS_URL: z.string().min(1).default(DEFAULT_REDIS_URL),
  SERVER_PORT: z.coerce.number().int().positive().default(3001),
  SERVER_HOST: z.string().min(1).default('127.0.0.1'),
  /** 课件单次自动修复超时上限（毫秒） */
  LAB_HEAL_TIMEOUT_MS: z.coerce.number().int().positive().default(25_000),
});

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

export function loadEnv(raw?: Record<string, string | undefined>): ServerEnv {
  if (!raw) {
    loadRootEnvFileIfPresent();
  }
  return EnvSchema.parse(raw ?? process.env);
}
