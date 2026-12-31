import { MemoryGraphResponseSchema, TokenLedgerResponseSchema } from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import {
  createMemoryDistillQueue,
  createMemoryDistillWorker,
} from '../src/queue/memory-distill.worker.js';
import { createLedgerService } from '../src/services/ledger.service.js';
import { createIntegrationTestContext } from './harness.js';

describe('BullMQ async memory distillation section links & fine-grained token ledger', () => {
  const ctx = createIntegrationTestContext([], { defaultAuth: true });
  const testQueueName = `codetutor-distill-test-${Date.now()}`;
  const slug = `distilled-fisher-${Date.now()}`;
  const sessionId = 'aaaaaaaa-0000-4000-8000-000000000001';
  const turnId = 'bbbbbbbb-0000-4000-8000-000000000002';
  let testUserId = '';

  beforeAll(async () => {
    await ensureSchema(ctx.database.pool);
    const auth = await ctx.authenticate('legacy-harness@example.com', 'password123');
    testUserId = auth.userId;
    await ctx.database.pool.query(
      `INSERT INTO learning_sessions (id, user_id, title)
       VALUES ($1, $2, 'Distillation Test Session')
       ON CONFLICT (id) DO UPDATE SET user_id = EXCLUDED.user_id`,
      [sessionId, testUserId],
    );
  });

  afterAll(async () => {
    await ctx.database.pool.query('DELETE FROM concept_nodes WHERE slug = $1', [slug]);
    await ctx.database.pool.query('DELETE FROM token_usage_ledger WHERE session_id = $1', [
      sessionId,
    ]);
    await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1', [sessionId]);
    await ctx.cleanup();
  });

  it('distills concept evidence with sourceSessionId and sourceSectionId via BullMQ worker and records scene ledger', async () => {
    const ledger = createLedgerService(ctx.database);
    const queue = createMemoryDistillQueue(ctx.redisUrl, testQueueName);
    const worker = createMemoryDistillWorker({
      redisUrl: ctx.redisUrl,
      database: ctx.database,
      ledger,
      queueName: testQueueName,
    });

    try {
      await worker.waitUntilReady();

      // Seed distinct scene records for ledger verification
      await ledger.record({
        userId: testUserId,
        sessionId,
        turnId,
        scene: 'tutor',
        model: 'test-model',
        inputTokens: 100,
        outputTokens: 50,
        durationMs: 320,
      });
      await ledger.record({
        userId: testUserId,
        sessionId,
        turnId,
        scene: 'lesson_create',
        model: 'test-model',
        inputTokens: 400,
        outputTokens: 800,
        durationMs: 1200,
      });
      await ledger.record({
        userId: testUserId,
        sessionId,
        turnId,
        scene: 'lesson_patch',
        model: 'test-model',
        inputTokens: 150,
        outputTokens: 200,
        durationMs: 500,
      });
      await ledger.record({
        userId: testUserId,
        sessionId,
        turnId,
        scene: 'lab_iterate',
        model: 'test-model',
        inputTokens: 600,
        outputTokens: 900,
        durationMs: 1800,
      });

      const job = await queue.add('distill-turn', {
        sessionId,
        turnId,
        sectionId: 'rule-72',
        discipline: '金融与经济学',
        conceptSlug: slug,
        conceptTitle: '费雪方程式与实际利率',
        verdict: 'weak',
        summary: '学习者混淆了名义利率与扣除通胀后的实际复合收益率。',
        sourceLabel: '活教材对话 · 异步蒸馏',
      });

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Distill worker timed out')), 10_000);
        worker.on('completed', (completedJob) => {
          if (completedJob.id === job.id) {
            clearTimeout(timeout);
            resolve();
          }
        });
        worker.on('failed', (failedJob, err) => {
          if (failedJob?.id === job.id) {
            clearTimeout(timeout);
            reject(err);
          }
        });
      });

      // Verify concept node & evidence link back to sessionId + sectionId
      const graphRes = await ctx.app.request('/api/memory/graph?seed=false');
      expect(graphRes.status).toBe(200);
      const graph = MemoryGraphResponseSchema.parse(await graphRes.json());
      const node = graph.nodes.find((n) => n.slug === slug);
      expect(node).toBeDefined();
      expect(node?.mastery).toBe('red');
      expect(node?.sourceSessionId).toBe(sessionId);
      expect(node?.sourceSectionId).toBe('rule-72');
      expect(node?.evidences[0]?.sessionId).toBe(sessionId);
      expect(node?.evidences[0]?.sectionId).toBe('rule-72');

      // Verify fine-grained ledger endpoint separates every scene accurately
      const ledgerRes = await ctx.app.request('/api/observability/ledger');
      expect(ledgerRes.status).toBe(200);
      const summary = TokenLedgerResponseSchema.parse(await ledgerRes.json());
      const findScene = (scene: string) => summary.byScene.find((s) => s.scene === scene);

      expect(findScene('tutor')?.totalTokens).toBeGreaterThanOrEqual(150);
      expect(findScene('lesson_create')?.totalTokens).toBeGreaterThanOrEqual(1200);
      expect(findScene('lesson_patch')?.totalTokens).toBeGreaterThanOrEqual(350);
      expect(findScene('lab_iterate')?.totalTokens).toBeGreaterThanOrEqual(1500);
      expect(findScene('memory_distill')?.calls).toBeGreaterThanOrEqual(1);
    } finally {
      await worker.close();
      await queue.obliterate({ force: true }).catch(() => {});
      await queue.close();
    }
  });
});
