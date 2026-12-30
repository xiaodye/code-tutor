import { createHash } from 'node:crypto';
import type {
  BackgroundJobStatus,
  ImportGithubRepoInput,
  SourceWorkspace,
} from '@code-tutor/shared';
import { Queue } from 'bullmq';
import type { RedisClient } from '../redis/client.js';
import type { SourceRepository } from '../repositories/source.repository.js';
import {
  DEAD_LETTER_QUEUE_NAME,
  DLQ_RECORD_PREFIX,
  SOURCE_IMPORT_QUEUE_NAME,
  buildDefaultJobOptions,
  parseBullMqConnection,
  type DeadLetterJobData,
  type SourceImportJobData,
} from './config.js';
import { parseGithubRepoUrl } from './source-import.worker.js';

/** 创建 BullMQ 异步任务调度与状态查询服务所需的依赖 */
export interface JobServiceDependencies {
  /** Redis 连接串 */
  redisUrl: string;
  /** Redis 客户端实例 */
  redis: RedisClient;
  /** PostgreSQL 源码工作区仓储 */
  sourceRepo: SourceRepository;
  /** 可选自定义队列名（便于测试隔离） */
  queueName?: string;
  /** 可选自定义死信队列名 */
  deadLetterQueueName?: string;
  /** 是否允许 `file://` 本地 Git Fixture 仓库（仅限集成测试） */
  allowLocalFileGit?: boolean;
  /** 可选覆盖重试次数与退避延迟 */
  retryOptions?: {
    /** 最大尝试次数 */
    attempts?: number;
    /** 初始指数退避毫秒数 */
    backoffDelayMs?: number;
  };
}

/**
 * 创建基于 BullMQ 的统一异步任务调度服务（幂等入队、指数退避重试、状态与死信查询）。
 * @param deps Redis、仓储与队列配置
 * @returns
 */
export function createJobService(deps: JobServiceDependencies) {
  const queueName = deps.queueName ?? SOURCE_IMPORT_QUEUE_NAME;
  const dlqName = deps.deadLetterQueueName ?? DEAD_LETTER_QUEUE_NAME;
  const connection = parseBullMqConnection(deps.redisUrl);
  const sourceImportQueue = new Queue<SourceImportJobData>(queueName, { connection });
  const deadLetterQueue = new Queue<DeadLetterJobData>(dlqName, { connection });

  return {
    /**
     * 校验 GitHub URL、创建排队中的源码工作区并向 BullMQ 投递异步浅克隆任务（不阻塞主对话）。
     * @param input GitHub 仓库地址、可选分支与会话 ID
     * @returns 新建或复用的工作区实体与 BullMQ 任务 ID
     */
    async enqueueGithubImport(
      input: ImportGithubRepoInput,
    ): Promise<{ workspace: SourceWorkspace; jobId: string }> {
      const parsed = parseGithubRepoUrl(input.repoUrl, input.branch, {
        allowLocalFileGit: deps.allowLocalFileGit,
      });

      const workspace = await deps.sourceRepo.createWorkspace({
        sessionId: input.sessionId ?? null,
        name: `${parsed.owner}/${parsed.repo}`,
        kind: 'github',
        repoUrl: parsed.normalizedUrl,
        branch: input.branch ?? null,
        status: 'queued',
      });

      // 基于工作区 ID 与仓库摘要生成可追踪的幂等任务 ID
      const repoHash = createHash('sha1').update(parsed.cacheSlug).digest('hex').slice(0, 8);
      const jobId = `gh-${repoHash}-${workspace.id.slice(0, 8)}`;

      await sourceImportQueue.add(
        'clone-github-repo',
        {
          workspaceId: workspace.id,
          repoUrl: parsed.normalizedUrl,
          branch: input.branch,
          sessionId: input.sessionId,
          cacheSlug: parsed.cacheSlug,
        },
        {
          ...buildDefaultJobOptions(deps.retryOptions),
          jobId,
        },
      );

      const updated = await deps.sourceRepo.updateWorkspace(workspace.id, { jobId });
      return { workspace: updated, jobId };
    },

    /**
     * 查询指定 BullMQ 任务的实时状态、重试进度及是否已隔离至死信队列。
     * @param jobId BullMQ 任务标识
     * @returns 任务状态详情；不存在时返回 null
     */
    async getJobStatus(jobId: string): Promise<BackgroundJobStatus | null> {
      if (deps.redis.client.status === 'wait') {
        await deps.redis.client.connect();
      }
      const dlqRaw = await deps.redis.client.get(`${DLQ_RECORD_PREFIX}${jobId}`).catch(() => null);
      const dlqRecord = dlqRaw ? (JSON.parse(dlqRaw) as DeadLetterJobData) : null;

      const job = await sourceImportQueue.getJob(jobId);
      if (!job) {
        if (!dlqRecord) return null;
        const payload = dlqRecord.payload as Partial<SourceImportJobData> | undefined;
        return {
          jobId,
          queue: dlqRecord.sourceQueue,
          state: 'dead_letter',
          attemptsMade: dlqRecord.attemptsMade,
          maxAttempts: dlqRecord.attemptsMade,
          progress: 0,
          workspaceId: payload?.workspaceId ?? null,
          failedReason: dlqRecord.failedReason,
          createdAt: null,
          finishedAt: dlqRecord.failedAt,
        };
      }

      const rawState = await job.getState();
      const maxAttempts = job.opts.attempts ?? 3;
      let state: BackgroundJobStatus['state'] = 'waiting';
      if (dlqRecord) {
        state = 'dead_letter';
      } else if (
        rawState === 'waiting' ||
        rawState === 'active' ||
        rawState === 'completed' ||
        rawState === 'failed' ||
        rawState === 'delayed'
      ) {
        state = rawState;
      }

      const numericProgress =
        typeof job.progress === 'number' ? job.progress : state === 'completed' ? 100 : 0;

      return {
        jobId: String(job.id ?? jobId),
        queue: queueName,
        state,
        attemptsMade: job.attemptsMade,
        maxAttempts,
        progress: Math.max(0, Math.min(100, numericProgress)),
        workspaceId: job.data.workspaceId ?? null,
        failedReason: dlqRecord?.failedReason ?? job.failedReason ?? null,
        createdAt: job.timestamp ? new Date(job.timestamp).toISOString() : null,
        finishedAt: job.finishedOn
          ? new Date(job.finishedOn).toISOString()
          : (dlqRecord?.failedAt ?? null),
      };
    },

    /**
     * 列出死信队列中当前隔离的失败任务列表（用于排查与运维观测）。
     * @returns
     */
    async listDeadLetters(): Promise<DeadLetterJobData[]> {
      const jobs = await deadLetterQueue.getJobs(
        ['waiting', 'delayed', 'completed', 'failed'],
        0,
        50,
      );
      return jobs.map((j) => j.data);
    },

    /**
     * 优雅关闭底层 BullMQ Queue 连接。
     */
    async close(): Promise<void> {
      await Promise.allSettled([sourceImportQueue.close(), deadLetterQueue.close()]);
    },
  };
}

/** BullMQ 异步任务调度服务类型 */
export type JobService = ReturnType<typeof createJobService>;
