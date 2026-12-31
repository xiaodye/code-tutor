import type { TutorSseEnvelope, TutorSsePayload } from '@warm-tutor/shared';
import type { RedisClient } from './client.js';

const STREAM_KEY_PREFIX = 'warm-tutor:sse:turn:';
const DEFAULT_STREAM_TTL_SECONDS = 3600;

type EnvelopeListener = (envelope: TutorSseEnvelope) => void;

function streamKey(turnId: string): string {
  return `${STREAM_KEY_PREFIX}${turnId}`;
}

/**
 * 判断某个 SSE 事件载荷是否标志着该回合流式输出已进入终态。
 * @param payload SSE 事件载荷
 * @returns
 */
export function isTerminalSsePayload(payload: TutorSsePayload): boolean {
  return (
    payload.type === 'turn_completed' || payload.type === 'turn_aborted' || payload.type === 'error'
  );
}

/**
 * 将结构化 SSE 事件信封编码为符合 W3C EventSource 规范的帧文本。
 * @param envelope 含 Redis Stream ID 的事件信封
 * @returns
 */
export function formatSseFrame(envelope: TutorSseEnvelope): string {
  return `id: ${envelope.id}\nevent: ${envelope.payload.type}\ndata: ${JSON.stringify(envelope)}\n\n`;
}

/**
 * 基于 Redis Stream 的结构化 SSE 事件总线：
 * 支持持久化缓冲（带 TTL）、按 `Last-Event-ID` 精确补发遗漏事件以及实时订阅推送。
 * @param redis Redis 客户端实例
 * @param ttlSeconds 单回合事件流过期时间（单位：秒，默认 3600）
 * @returns
 */
export function createSseEventBus(redis: RedisClient, ttlSeconds = DEFAULT_STREAM_TTL_SECONDS) {
  const listenersByTurn = new Map<string, Set<EnvelopeListener>>();
  const activeTurns = new Set<string>();

  async function ensureConnected(): Promise<void> {
    if (redis.client.status === 'wait') {
      await redis.client.connect();
    }
  }

  return {
    /**
     * 标记回合进入活跃流式状态（使后续重连客户端在补发历史事件后继续等待实时事件）。
     * @param turnId 回合 UUID
     */
    markActive(turnId: string): void {
      activeTurns.add(turnId);
    },

    /**
     * 标记回合结束并释放订阅者集合。
     * @param turnId 回合 UUID
     */
    markFinished(turnId: string): void {
      activeTurns.delete(turnId);
      listenersByTurn.delete(turnId);
    },

    /**
     * 查询回合当前是否仍处于活跃生成态。
     * @param turnId 回合 UUID
     * @returns
     */
    isActive(turnId: string): boolean {
      return activeTurns.has(turnId);
    },

    /**
     * 向 Redis Stream 写入单条 SSE 事件并广播给同进程所有实时订阅者。
     * @param turnId 回合 UUID
     * @param sessionId 会话 UUID
     * @param payload 结构化事件载荷
     * @returns
     */
    async publish(
      turnId: string,
      sessionId: string,
      payload: TutorSsePayload,
    ): Promise<TutorSseEnvelope> {
      await ensureConnected();
      const timestamp = new Date().toISOString();
      const key = streamKey(turnId);

      // 先写入占位载荷拿到 Redis 单调递增 Stream ID，使信封内 id 与 SSE id 严格一致
      const streamId = await redis.client.xadd(
        key,
        '*',
        'turnId',
        turnId,
        'sessionId',
        sessionId,
        'timestamp',
        timestamp,
        'payload',
        JSON.stringify(payload),
      );

      if (!streamId) {
        throw new Error(`Failed to append SSE event to Redis Stream ${key}`);
      }

      await redis.client.expire(key, ttlSeconds);

      const envelope: TutorSseEnvelope = {
        id: streamId,
        turnId,
        sessionId,
        timestamp,
        payload,
      };

      const listeners = listenersByTurn.get(turnId);
      if (listeners) {
        for (const listener of listeners) {
          listener(envelope);
        }
      }

      if (isTerminalSsePayload(payload)) {
        activeTurns.delete(turnId);
      }

      return envelope;
    },

    /**
     * 从 Redis Stream 读取指定 `lastEventId` 之后的所有遗漏事件（用于断线重放与刷新恢复）。
     * @param turnId 回合 UUID
     * @param lastEventId 客户端最后成功处理的 SSE 事件 ID（缺省时从头读取）
     * @returns
     */
    async readAfter(turnId: string, lastEventId?: string | null): Promise<TutorSseEnvelope[]> {
      await ensureConnected();
      const key = streamKey(turnId);
      const start = lastEventId && lastEventId.trim().length > 0 ? `(${lastEventId.trim()}` : '-';

      const rawEntries = await redis.client.xrange(key, start, '+');
      const envelopes: TutorSseEnvelope[] = [];

      for (const [id, fields] of rawEntries) {
        const record: Record<string, string> = {};
        for (let i = 0; i < fields.length; i += 2) {
          const fieldName = fields[i];
          const fieldVal = fields[i + 1];
          if (fieldName !== undefined && fieldVal !== undefined) {
            record[fieldName] = fieldVal;
          }
        }
        if (!record.payload || !record.turnId || !record.sessionId) continue;
        envelopes.push({
          id,
          turnId: record.turnId,
          sessionId: record.sessionId,
          timestamp: record.timestamp ?? new Date().toISOString(),
          payload: JSON.parse(record.payload) as TutorSsePayload,
        });
      }

      return envelopes;
    },

    /**
     * 订阅指定回合的实时增量 SSE 事件。
     * @param turnId 回合 UUID
     * @param listener 事件回调函数
     * @returns 取消订阅函数
     */
    subscribe(turnId: string, listener: EnvelopeListener): () => void {
      let set = listenersByTurn.get(turnId);
      if (!set) {
        set = new Set();
        listenersByTurn.set(turnId, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) {
          listenersByTurn.delete(turnId);
        }
      };
    },
  };
}

/** Redis Stream SSE 事件总线实例类型 */
export type SseEventBus = ReturnType<typeof createSseEventBus>;
