import type { HealthResponse, ServiceHealth } from '@code-tutor/shared';
import type { DatabaseClient } from '../db/client.js';
import type { RedisClient } from '../redis/client.js';
import type { ResearchService } from './research.service.js';

/** 健康检查服务依赖 */
export interface HealthServiceDeps {
  /** PostgreSQL 主库客户端 */
  database: DatabaseClient;
  /** Redis 实例客户端 */
  redis: RedisClient;
  /** 可选联网调研服务（用于探活自托管 SearXNG，不影响核心存储状态） */
  researchService?: ResearchService;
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

/**
 * 创建基础设施健康检查服务，区分核心存储（PostgreSQL / Redis）故障与 SearXNG 搜索调研降级。
 * @param deps 基础设施探活依赖
 * @returns
 */
export function createHealthService(deps: HealthServiceDeps) {
  return {
    /**
     * 并行探活 PostgreSQL、Redis 与可选 SearXNG 服务。
     * @returns
     */
    async check(): Promise<HealthResponse> {
      const [postgres, redis, searxng] = await Promise.all([
        probeService(deps.database.ping),
        probeService(deps.redis.ping),
        deps.researchService ? deps.researchService.probeSearxng() : Promise.resolve(undefined),
      ]);

      return {
        status: postgres.ok && redis.ok ? 'ok' : 'degraded',
        researchDegraded: searxng ? !searxng.ok : false,
        timestamp: new Date().toISOString(),
        services: {
          postgres,
          redis,
          ...(searxng ? { searxng } : {}),
        },
      };
    },
  };
}
