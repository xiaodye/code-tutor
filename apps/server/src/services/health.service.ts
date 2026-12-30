import type { HealthResponse, ServiceHealth } from '@code-tutor/shared';
import type { DatabaseClient } from '../db/client.js';
import type { RedisClient } from '../redis/client.js';

export interface HealthServiceDeps {
  database: DatabaseClient;
  redis: RedisClient;
}

async function probeService(pingFn: () => Promise<number>): Promise<ServiceHealth> {
  const start = performance.now();
  try {
    const latencyMs = await pingFn();
    return { ok: true, latencyMs };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - start),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function createHealthService(deps: HealthServiceDeps) {
  return {
    async check(): Promise<HealthResponse> {
      const [postgres, redis] = await Promise.all([
        probeService(deps.database.ping),
        probeService(deps.redis.ping),
      ]);

      return {
        status: postgres.ok && redis.ok ? 'ok' : 'degraded',
        timestamp: new Date().toISOString(),
        services: {
          postgres,
          redis,
        },
      };
    },
  };
}
