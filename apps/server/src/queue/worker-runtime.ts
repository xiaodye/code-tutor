import { Queue } from 'bullmq';
import { DEAD_LETTER_QUEUE_NAME, parseBullMqConnection, type DeadLetterJobData } from './config.js';

/** 创建 BullMQ 后台 Worker 运行时骨架所需配置 */
export interface WorkerRuntimeOptions {
  /** Redis 连接串（供 BullMQ 队列与死信队列使用） */
  redisUrl: string;
  /** 可选自定义死信队列名称（便于测试隔离） */
  deadLetterQueueName?: string;
}

/** BullMQ 后台 Worker 运行时生命周期句柄 */
export interface WorkerRuntimeHandle {
  /** 已连接的统一死信队列实例 */
  deadLetterQueue: Queue<DeadLetterJobData>;
  /** 校验底层 Redis 与 BullMQ 队列连接就绪 */
  waitUntilReady: () => Promise<void>;
  /** 优雅关闭全部队列与 Worker 句柄 */
  close: () => Promise<void>;
}

/**
 * 创建 BullMQ 后台 Worker 运行时骨架（当前维持统一死信队列连接与优雅停机生命周期，待异步记忆蒸馏 Worker 直接挂入）。
 * @param options Redis 连接串与可选队列名覆盖
 * @returns
 */
export function createWorkerRuntime(options: WorkerRuntimeOptions): WorkerRuntimeHandle {
  const connection = parseBullMqConnection(options.redisUrl);
  const deadLetterQueue = new Queue<DeadLetterJobData>(
    options.deadLetterQueueName ?? DEAD_LETTER_QUEUE_NAME,
    { connection },
  );

  return {
    deadLetterQueue,
    async waitUntilReady() {
      await deadLetterQueue.waitUntilReady();
    },
    async close() {
      await deadLetterQueue.close();
    },
  };
}
