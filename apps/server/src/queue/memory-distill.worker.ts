import { Queue, Worker, type Job } from 'bullmq';
import { eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { conceptNodes, learningEvidences } from '../db/schema.js';
import type { LedgerService } from '../services/ledger.service.js';
import { buildDefaultJobOptions, parseBullMqConnection } from './config.js';

/** 异步记忆蒸馏队列名称 */
export const MEMORY_DISTILL_QUEUE_NAME = 'warm-tutor-memory-distill';

/** 异步记忆蒸馏任务载荷 */
export interface MemoryDistillJobData {
  /** 来源学习会话 UUID */
  sessionId: string;
  /** 来源对话回合 UUID */
  turnId: string;
  /** 可选来源活教材章节 sectionId（用于图谱回跳精准定位） */
  sectionId?: string | null;
  /** 可选学科分类 */
  discipline?: string | null;
  /** 提炼的目标概念短标识 */
  conceptSlug: string;
  /** 概念标题 */
  conceptTitle: string;
  /** 判定结论（weak | learning | mastered） */
  verdict: 'weak' | 'learning' | 'mastered';
  /** 面向学习者的错因或掌握摘要 */
  summary: string;
  /** 可选证据来源文案 */
  sourceLabel?: string;
}

/**
 * 执行单条记忆蒸馏任务：在 PostgreSQL 幂等更新概念节点及关联 `sessionId`/`sectionId` 证据链，并记入账本。
 * @param database PostgreSQL 客户端
 * @param data 蒸馏任务载荷
 * @param ledger 可选 Token 账本服务
 * @returns 更新后的概念节点 UUID
 */
export async function processMemoryDistillJob(
  database: DatabaseClient,
  data: MemoryDistillJobData,
  ledger?: LedgerService,
): Promise<{ conceptId: string }> {
  const start = performance.now();
  const mastery = data.verdict === 'weak' ? 'red' : data.verdict === 'mastered' ? 'green' : 'amber';

  const conceptId = await database.db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(conceptNodes)
      .where(eq(conceptNodes.slug, data.conceptSlug))
      .limit(1);

    let targetId: string;
    if (existingRows[0]) {
      const [updated] = await tx
        .update(conceptNodes)
        .set({
          mastery,
          sourceSessionId: data.sessionId,
          sourceSectionId: data.sectionId ?? existingRows[0].sourceSectionId,
          updatedAt: new Date(),
        })
        .where(eq(conceptNodes.id, existingRows[0].id))
        .returning({ id: conceptNodes.id });
      targetId = updated?.id ?? existingRows[0].id;
    } else {
      const [inserted] = await tx
        .insert(conceptNodes)
        .values({
          slug: data.conceptSlug,
          title: data.conceptTitle,
          category: data.discipline ?? '综合学科',
          mastery,
          notes: '',
          sourceSessionId: data.sessionId,
          sourceSectionId: data.sectionId ?? null,
          isDemoSeed: false,
        })
        .returning({ id: conceptNodes.id });
      if (!inserted) throw new Error('Failed to insert distilled concept node');
      targetId = inserted.id;
    }

    await tx.insert(learningEvidences).values({
      conceptId: targetId,
      source: data.sourceLabel ?? '异步记忆蒸馏',
      verdict: data.verdict,
      summary: data.summary,
      payload: {
        sessionId: data.sessionId,
        turnId: data.turnId,
        ...(data.sectionId ? { sectionId: data.sectionId } : {}),
      },
    });

    return targetId;
  });

  if (ledger) {
    await ledger
      .record({
        sessionId: data.sessionId,
        turnId: data.turnId,
        scene: 'memory_distill',
        model: 'distiller-v1',
        inputTokens: Math.max(10, Math.round(data.summary.length * 0.8)),
        outputTokens: 24,
        durationMs: Math.round(performance.now() - start),
      })
      .catch(() => {});
  }

  return { conceptId };
}

/**
 * 创建异步记忆蒸馏 BullMQ 队列客户端。
 * @param redisUrl Redis 连接串
 * @param queueName 可选队列名覆盖（便于测试隔离）
 * @returns
 */
export function createMemoryDistillQueue(
  redisUrl: string,
  queueName = MEMORY_DISTILL_QUEUE_NAME,
): Queue<MemoryDistillJobData> {
  return new Queue<MemoryDistillJobData>(queueName, {
    connection: parseBullMqConnection(redisUrl),
    defaultJobOptions: buildDefaultJobOptions(),
  });
}

/**
 * 创建并启动异步记忆蒸馏 BullMQ Worker 消费者。
 * @param options Redis 连接串、数据库客户端与可选账本服务
 * @returns
 */
export function createMemoryDistillWorker(options: {
  redisUrl: string;
  database: DatabaseClient;
  ledger?: LedgerService;
  queueName?: string;
}): Worker<MemoryDistillJobData, { conceptId: string }> {
  return new Worker<MemoryDistillJobData, { conceptId: string }>(
    options.queueName ?? MEMORY_DISTILL_QUEUE_NAME,
    async (job: Job<MemoryDistillJobData>) =>
      processMemoryDistillJob(options.database, job.data, options.ledger),
    {
      connection: parseBullMqConnection(options.redisUrl),
      concurrency: 2,
    },
  );
}
