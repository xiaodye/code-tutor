import type { ConnectionOptions } from 'bullmq';

/** 耗尽重试次数后的统一死信隔离队列名称 */
export const DEAD_LETTER_QUEUE_NAME = 'warm-tutor-dead-letter';
/** Redis 中用于按原始 jobId 快速查询死信记录的键前缀 */
export const DLQ_RECORD_PREFIX = 'warm-tutor:dlq:';
/** 死信记录在 Redis 中的保留时长（7 天，单位：秒） */
export const DLQ_RECORD_TTL_SECONDS = 7 * 24 * 3600;

/** 死信队列隔离任务载荷 */
export interface DeadLetterJobData {
  /** 原始失败任务所属队列名 */
  sourceQueue: string;
  /** 原始失败任务 ID */
  originalJobId: string;
  /** 原始任务载荷 */
  payload: unknown;
  /** 最终失败原因 */
  failedReason: string;
  /** 已尝试总次数 */
  attemptsMade: number;
  /** 写入死信队列的 ISO-8601 UTC 时间戳 */
  failedAt: string;
}

/**
 * 将 `REDIS_URL` 解析为 BullMQ 兼容的 `ConnectionOptions`（强制 `maxRetriesPerRequest: null`）。
 * @param redisUrl Redis 连接字符串
 * @returns
 */
export function parseBullMqConnection(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const db = url.pathname && url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0;
  return {
    host: url.hostname || '127.0.0.1',
    port: url.port ? Number(url.port) : 6379,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(Number.isFinite(db) && db > 0 ? { db } : {}),
    maxRetriesPerRequest: null,
  };
}
