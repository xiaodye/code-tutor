import type { LlmUsageScene, TokenLedgerResponse } from '@warm-tutor/shared';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { learningSessions, tokenUsageLedger } from '../db/schema.js';

const ALL_SCENES: LlmUsageScene[] = [
  'tutor',
  'lesson_create',
  'lesson_patch',
  'lab_generate',
  'lab_iterate',
  'lab_heal',
  'memory_distill',
];

/** 写入一条细粒度 Token 账本记录的入参 */
export interface RecordLedgerEntryInput {
  /** 所属用户 UUID（缺失时尝试通过 sessionId 反查会话所属用户） */
  userId?: string | null;
  /** 关联会话 UUID（可选） */
  sessionId?: string | null;
  /** 关联回合 UUID（可选） */
  turnId?: string | null;
  /** 业务调用场景标签 */
  scene: LlmUsageScene;
  /** 调用的模型名称 */
  model?: string;
  /** 输入 Token 数量 */
  inputTokens: number;
  /** 输出 Token 数量 */
  outputTokens: number;
  /** 耗时（毫秒） */
  durationMs: number;
}

/**
 * 创建基于 PostgreSQL 的细粒度 LLM Token 与耗时观测账本服务。
 * @param database PostgreSQL 客户端实例
 * @returns
 */
export function createLedgerService(database: DatabaseClient) {
  const { db } = database;

  return {
    /**
     * 写入单次模型调用的场景 Token 用量与耗时记录（非阻塞安全落盘）。
     * @param input 场景标签、Token 与耗时统计
     */
    async record(input: RecordLedgerEntryInput): Promise<void> {
      let resolvedUserId = input.userId ?? null;
      if (!resolvedUserId && input.sessionId) {
        const [session] = await db
          .select({ userId: learningSessions.userId })
          .from(learningSessions)
          .where(eq(learningSessions.id, input.sessionId))
          .limit(1);
        resolvedUserId = session?.userId ?? null;
      }
      if (!resolvedUserId) {
        return;
      }

      await db.insert(tokenUsageLedger).values({
        userId: resolvedUserId,
        sessionId: input.sessionId ?? null,
        turnId: input.turnId ?? null,
        scene: input.scene,
        model: input.model ?? 'unknown',
        inputTokens: Math.max(0, Math.round(input.inputTokens)),
        outputTokens: Math.max(0, Math.round(input.outputTokens)),
        durationMs: Math.max(0, Math.round(input.durationMs)),
      });
    },

    /**
     * 按全部观测场景汇总指定用户的 Token 用量与总耗时明细。
     * @param userId 当前登录用户 UUID
     * @returns
     */
    async getSummary(userId: string): Promise<TokenLedgerResponse> {
      const result = await db.execute(sql`
        SELECT
          scene,
          COUNT(*)::int AS calls,
          COALESCE(SUM(input_tokens), 0)::int AS input_tokens,
          COALESCE(SUM(output_tokens), 0)::int AS output_tokens,
          COALESCE(SUM(duration_ms), 0)::int AS total_duration_ms
        FROM token_usage_ledger
        WHERE user_id = ${userId}
        GROUP BY scene
      `);

      const rowMap = new Map<
        string,
        { calls: number; inputTokens: number; outputTokens: number; totalDurationMs: number }
      >();
      for (const row of result.rows as Array<{
        scene: string;
        calls: number;
        input_tokens: number;
        output_tokens: number;
        total_duration_ms: number;
      }>) {
        rowMap.set(row.scene, {
          calls: Number(row.calls ?? 0),
          inputTokens: Number(row.input_tokens ?? 0),
          outputTokens: Number(row.output_tokens ?? 0),
          totalDurationMs: Number(row.total_duration_ms ?? 0),
        });
      }

      let totalTokens = 0;
      let totalDurationMs = 0;
      const byScene = ALL_SCENES.map((scene) => {
        const stats = rowMap.get(scene) ?? {
          calls: 0,
          inputTokens: 0,
          outputTokens: 0,
          totalDurationMs: 0,
        };
        const sceneTotal = stats.inputTokens + stats.outputTokens;
        totalTokens += sceneTotal;
        totalDurationMs += stats.totalDurationMs;
        return {
          scene,
          calls: stats.calls,
          inputTokens: stats.inputTokens,
          outputTokens: stats.outputTokens,
          totalTokens: sceneTotal,
          totalDurationMs: stats.totalDurationMs,
        };
      });

      return { totalTokens, totalDurationMs, byScene };
    },
  };
}

/** Token 观测账本服务实例类型 */
export type LedgerService = ReturnType<typeof createLedgerService>;
