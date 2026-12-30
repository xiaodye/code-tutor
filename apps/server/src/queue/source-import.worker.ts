import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Queue, Worker, type Job } from 'bullmq';
import type { RedisClient } from '../redis/client.js';
import type { SourceRepository } from '../repositories/source.repository.js';
import { countWorkspaceFiles } from '../services/source.service.js';
import {
  DEAD_LETTER_QUEUE_NAME,
  DLQ_RECORD_PREFIX,
  DLQ_RECORD_TTL_SECONDS,
  SOURCE_IMPORT_QUEUE_NAME,
  parseBullMqConnection,
  type DeadLetterJobData,
  type SourceImportJobData,
} from './config.js';

const execFileAsync = promisify(execFile);

/** 解析后的 GitHub 公开仓库元数据 */
export interface ParsedGithubRepo {
  /** 仓库拥有者（用户或组织名） */
  owner: string;
  /** 仓库名称（不含 .git 后缀） */
  repo: string;
  /** 规范化后的 HTTPS 克隆地址 */
  normalizedUrl: string;
  /** 用于缓存目录命名的安全 slug */
  cacheSlug: string;
}

/** 当传入非合法公开 GitHub 仓库地址时抛出的校验异常 */
export class InvalidGithubUrlError extends Error {
  /** 机器可读错误码 */
  readonly code = 'INVALID_GITHUB_URL';

  constructor(url: string) {
    super(`仅支持公开 GitHub 仓库 HTTPS 链接（形如 https://github.com/owner/repo）：${url}`);
    this.name = 'InvalidGithubUrlError';
  }
}

/**
 * 校验并规范化公开 GitHub 仓库地址（集成测试模式可显式放行本地 `file://` Git Fixture）。
 * @param rawUrl 用户输入的仓库 URL
 * @param branch 可选分支名
 * @param options 校验选项（`allowLocalFileGit` 仅用于自动化测试）
 * @returns
 */
export function parseGithubRepoUrl(
  rawUrl: string,
  branch?: string,
  options?: { allowLocalFileGit?: boolean },
): ParsedGithubRepo {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidGithubUrlError(rawUrl);
  }

  if (options?.allowLocalFileGit && parsed.protocol === 'file:') {
    const segments = parsed.pathname.split('/').filter(Boolean);
    const repoRaw = segments[segments.length - 1] ?? 'fixture-repo';
    const repo = repoRaw.replace(/\.git$/i, '');
    const safeRepo = repo.replace(/[^A-Za-z0-9._-]/g, '_');
    const safeBranch = branch ? `__${branch.replace(/[^A-Za-z0-9._-]/g, '_')}` : '';
    return {
      owner: 'local-fixture',
      repo,
      normalizedUrl: trimmed,
      cacheSlug: `fixture__${safeRepo}${safeBranch}`,
    };
  }

  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') {
    throw new InvalidGithubUrlError(rawUrl);
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new InvalidGithubUrlError(rawUrl);
  }

  const owner = segments[0] ?? '';
  const repo = (segments[1] ?? '').replace(/\.git$/i, '');
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new InvalidGithubUrlError(rawUrl);
  }

  const safeBranch = branch ? `__${branch.replace(/[^A-Za-z0-9._-]/g, '_')}` : '';
  return {
    owner,
    repo,
    normalizedUrl: `https://github.com/${owner}/${repo}.git`,
    cacheSlug: `${owner}__${repo}${safeBranch}`,
  };
}

/** 创建 BullMQ 源码导入 Worker 所需的配置与依赖 */
export interface SourceImportWorkerOptions {
  /** Redis 连接串 */
  redisUrl: string;
  /** Redis 客户端（用于写入死信查询元数据） */
  redis: RedisClient;
  /** PostgreSQL 源码工作区仓储 */
  sourceRepo: SourceRepository;
  /** 受控本地浅克隆缓存根目录 */
  cacheDir: string;
  /** 可选自定义队列名（集成测试用于隔离并发队列） */
  queueName?: string;
  /** 可选自定义死信队列名 */
  deadLetterQueueName?: string;
  /** 是否允许 `file://` 本地 Git Fixture 仓库（仅限集成测试） */
  allowLocalFileGit?: boolean;
  /** 可选自定义浅克隆执行函数（默认调用系统 git clone --depth 1） */
  cloneRunner?: (params: { repoUrl: string; targetDir: string; branch?: string }) => Promise<void>;
}

async function defaultShallowClone(params: {
  repoUrl: string;
  targetDir: string;
  branch?: string;
}): Promise<void> {
  const args = ['clone', '--depth', '1', '--single-branch'];
  if (params.branch) {
    args.push('--branch', params.branch);
  }
  args.push(params.repoUrl, params.targetDir);

  await execFileAsync('git', args, {
    timeout: 90_000,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
    },
  });
}

/**
 * 创建同仓独立运行的 BullMQ GitHub 浅克隆 Worker（含缓存复用、进度上报与死信队列隔离）。
 * @param options Worker 依赖与缓存目录配置
 * @returns
 */
export function createSourceImportWorker(options: SourceImportWorkerOptions) {
  const queueName = options.queueName ?? SOURCE_IMPORT_QUEUE_NAME;
  const dlqName = options.deadLetterQueueName ?? DEAD_LETTER_QUEUE_NAME;
  const connection = parseBullMqConnection(options.redisUrl);
  const deadLetterQueue = new Queue<DeadLetterJobData>(dlqName, { connection });
  const cloneRunner = options.cloneRunner ?? defaultShallowClone;

  const worker = new Worker<SourceImportJobData>(
    queueName,
    async (job: Job<SourceImportJobData>) => {
      const { workspaceId, repoUrl, branch, cacheSlug } = job.data;

      await job.updateProgress(10);
      await options.sourceRepo.updateWorkspace(workspaceId, {
        status: 'cloning',
        errorMessage: null,
        jobId: String(job.id ?? ''),
      });

      const parsed = parseGithubRepoUrl(repoUrl, branch, {
        allowLocalFileGit: options.allowLocalFileGit,
      });

      await mkdir(options.cacheDir, { recursive: true });
      const targetDir = join(options.cacheDir, cacheSlug || parsed.cacheSlug);
      await job.updateProgress(35);

      // 相同仓库支持本地缓存复用，避免重复网络拉取
      if (!existsSync(join(targetDir, '.git'))) {
        if (existsSync(targetDir)) {
          await rm(targetDir, { recursive: true, force: true });
        }
        await cloneRunner({
          repoUrl: parsed.normalizedUrl,
          targetDir,
          branch,
        });
      }

      await job.updateProgress(80);
      const fileCount = await countWorkspaceFiles(targetDir);

      await options.sourceRepo.updateWorkspace(workspaceId, {
        rootPath: targetDir,
        status: 'ready',
        errorMessage: null,
        fileCount,
      });

      await job.updateProgress(100);
      return { workspaceId, rootPath: targetDir, fileCount };
    },
    {
      connection,
      concurrency: 2,
    },
  );

  worker.on('failed', async (job, err) => {
    if (!job) return;
    const maxAttempts = job.opts.attempts ?? 3;
    const reason = err?.message || 'GitHub 仓库浅克隆失败';
    const isFinalFailure = job.attemptsMade >= maxAttempts;

    await options.sourceRepo
      .updateWorkspace(job.data.workspaceId, {
        status: isFinalFailure ? 'failed' : 'queued',
        errorMessage: reason,
      })
      .catch(() => {
        // Ignore workspace cleanup races in tests.
      });

    if (isFinalFailure) {
      const dlqPayload: DeadLetterJobData = {
        sourceQueue: queueName,
        originalJobId: String(job.id ?? ''),
        payload: job.data,
        failedReason: reason,
        attemptsMade: job.attemptsMade,
        failedAt: new Date().toISOString(),
      };
      await deadLetterQueue.add('dead-letter', dlqPayload, {
        jobId: `dlq-${String(job.id ?? Date.now())}`,
      });
      try {
        if (options.redis.client.status === 'wait') {
          await options.redis.client.connect();
        }
        await options.redis.client.set(
          `${DLQ_RECORD_PREFIX}${String(job.id ?? '')}`,
          JSON.stringify(dlqPayload),
          'EX',
          DLQ_RECORD_TTL_SECONDS,
        );
      } catch {
        // Dead-letter queue itself already received the record.
      }
    }
  });

  return {
    worker,
    deadLetterQueue,
    /**
     * 优雅关闭 Worker 与死信队列连接。
     */
    async close(): Promise<void> {
      await Promise.allSettled([worker.close(), deadLetterQueue.close()]);
    },
  };
}
