import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createWorkerRuntime, type WorkerRuntimeHandle } from '../src/queue/worker-runtime.js';
import { createIntegrationTestContext } from './harness.js';

describe('BullMQ worker runtime over real Redis', () => {
  const ctx = createIntegrationTestContext();
  const queueName = `warm-tutor-worker-runtime-test-${process.pid}-${Date.now()}-${randomUUID()}`;
  let runtime: WorkerRuntimeHandle | null = null;

  afterAll(async () => {
    if (runtime) {
      await runtime.deadLetterQueue.obliterate({ force: true }).catch(() => {});
      await runtime.close();
    }
    await ctx.cleanup();
  });

  it('waits until ready, round-trips a dead-letter job, and closes the queue connection', async () => {
    runtime = createWorkerRuntime({ redisUrl: ctx.redisUrl, deadLetterQueueName: queueName });
    await runtime.waitUntilReady();

    const jobId = `dead-letter-${randomUUID()}`;
    const payload = {
      sourceQueue: 'warm-tutor-test',
      originalJobId: jobId,
      payload: { answer: 42 },
      failedReason: 'simulated failure',
      attemptsMade: 3,
      failedAt: new Date().toISOString(),
    };

    const enqueued = await runtime.deadLetterQueue.add('dead-letter', payload, { jobId });
    expect(enqueued.id).toBe(jobId);

    // 运行时当前不注册消费者，死信队列的接缝是“写入后可按 jobId 取回”，等待后续人工或批次处理。
    const reloaded = await runtime.deadLetterQueue.getJob(jobId);
    expect(reloaded).toBeDefined();
    expect(reloaded?.data).toEqual(payload);

    await runtime.deadLetterQueue.obliterate({ force: true });
    await runtime.close();

    // 关闭后底层 Redis 连接已释放，不再接受新的队列操作。
    await expect(runtime.deadLetterQueue.add('dead-letter', payload)).rejects.toThrow();
  });
});
