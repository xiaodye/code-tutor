import { z } from 'zod';

const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://codetutor:codetutor@127.0.0.1:5433/codetutor'),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6380'),
  SERVER_PORT: z.coerce.number().int().positive().default(3001),
  SERVER_HOST: z.string().min(1).default('127.0.0.1'),
});

export type ServerEnv = z.infer<typeof EnvSchema>;

export function loadEnv(raw: Record<string, string | undefined> = process.env): ServerEnv {
  return EnvSchema.parse(raw);
}
