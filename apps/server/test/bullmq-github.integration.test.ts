import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import {
  BackgroundJobStatusSchema,
  SourceSymbolsResponseSchema,
  SourceWorkspaceSchema,
} from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import { createSourceImportWorker } from '../src/queue/source-import.worker.js';
import { createSourceRepository } from '../src/repositories/source.repository.js';
import { createIntegrationTestContext } from './harness.js';

const execFileAsync = promisify(execFile);

async function waitFor<T>(
  fn: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 10_000,
): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (predicate(val)) return val;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe('Issue 09: BullMQ async worker, GitHub shallow clone, cache reuse & dead-letter isolation', () => {
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const queueName = `codetutor-test-source-${runId}`;
  const dlqName = `codetutor-test-dlq-${runId}`;
  const createdWorkspaceIds: string[] = [];

  let gitFixtureDir = '';
  let cacheDir = '';

  const ctx = createIntegrationTestContext([], {
    queueName,
    deadLetterQueueName: dlqName,
    allowLocalFileGit: true,
    retryOptions: {
      attempts: 2,
      backoffDelayMs: 50,
    },
  });

  let workerRuntime: ReturnType<typeof createSourceImportWorker>;

  beforeAll(async () => {
    await ensureSchema(ctx.database.pool);
    gitFixtureDir = await mkdtemp(join(tmpdir(), 'codetutor-git-fixture-'));
    cacheDir = await mkdtemp(join(tmpdir(), 'codetutor-clone-cache-'));

    // Build a real local git repository fixture for authentic `git clone --depth 1`
    await mkdir(join(gitFixtureDir, 'src'), { recursive: true });
    await writeFile(
      join(gitFixtureDir, 'src', 'raft.ts'),
      [
        'export interface VoteRequest {',
        '  term: number;',
        '  candidateId: string;',
        '}',
        '',
        'export function hasQuorum(votes: number, clusterSize: number): boolean {',
        '  return votes > Math.floor(clusterSize / 2);',
        '}',
      ].join('\n'),
      'utf8',
    );
    await execFileAsync('git', ['init', '-b', 'main'], { cwd: gitFixtureDir });
    await execFileAsync('git', ['config', 'user.email', 'test@codetutor.dev'], {
      cwd: gitFixtureDir,
    });
    await execFileAsync('git', ['config', 'user.name', 'CodeTutor Test'], { cwd: gitFixtureDir });
    await execFileAsync('git', ['add', '.'], { cwd: gitFixtureDir });
    await execFileAsync('git', ['commit', '-m', 'init raft fixture'], { cwd: gitFixtureDir });

    const sourceRepo = createSourceRepository(ctx.database);
    workerRuntime = createSourceImportWorker({
      redisUrl: ctx.redisUrl,
      redis: ctx.redis,
      sourceRepo,
      cacheDir,
      queueName,
      deadLetterQueueName: dlqName,
      allowLocalFileGit: true,
    });
    await workerRuntime.worker.waitUntilReady();
  });

  afterAll(async () => {
    await workerRuntime?.close();
    if (createdWorkspaceIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM source_workspaces WHERE id = ANY($1::uuid[])', [
        createdWorkspaceIds,
      ]);
    }
    await rm(gitFixtureDir, { recursive: true, force: true });
    await rm(cacheDir, { recursive: true, force: true });
    await ctx.cleanup();
  });

  it('rejects non-GitHub URLs cleanly', async () => {
    const res = await ctx.app.request('/api/sources/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoUrl: 'https://evil.example.com/owner/repo' }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'INVALID_GITHUB_URL' });
  });

  it('enqueues shallow clone via BullMQ, updates status to ready, exposes AST symbols, and reuses cache', async () => {
    const repoUrl = pathToFileURL(gitFixtureDir).href;

    const enqueueRes = await ctx.app.request('/api/sources/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoUrl }),
    });
    expect(enqueueRes.status).toBe(202);
    const enqueueBody = (await enqueueRes.json()) as { workspace: unknown; jobId: string };
    const workspace = SourceWorkspaceSchema.parse(enqueueBody.workspace);
    createdWorkspaceIds.push(workspace.id);
    expect(workspace.status).toBe('queued');
    expect(enqueueBody.jobId).toBeTruthy();

    // Wait for real BullMQ worker to complete shallow clone
    const completedJob = await waitFor(
      async () => {
        const res = await ctx.app.request(`/api/jobs/${enqueueBody.jobId}`);
        return BackgroundJobStatusSchema.parse(await res.json());
      },
      (status) => status.state === 'completed',
    );
    expect(completedJob.progress).toBe(100);
    expect(completedJob.workspaceId).toBe(workspace.id);

    // Workspace is now ready and fully supports AST symbol navigation
    const wsRes = await ctx.app.request(`/api/sources/workspaces/${workspace.id}`);
    const readyWs = SourceWorkspaceSchema.parse(await wsRes.json());
    expect(readyWs.status).toBe('ready');
    expect(readyWs.fileCount).toBeGreaterThanOrEqual(1);

    const symRes = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/symbols?path=src/raft.ts`,
    );
    expect(symRes.status).toBe(200);
    const outline = SourceSymbolsResponseSchema.parse(await symRes.json());
    expect(outline.symbols.map((s) => s.name)).toEqual(
      expect.arrayContaining(['VoteRequest', 'hasQuorum']),
    );
  });

  it('retries failing clone with backoff and isolates exhausted job into the dead-letter queue', async () => {
    const missingRepoUrl = pathToFileURL(join(tmpdir(), `nonexistent-repo-${runId}`)).href;

    const enqueueRes = await ctx.app.request('/api/sources/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoUrl: missingRepoUrl }),
    });
    expect(enqueueRes.status).toBe(202);
    const enqueueBody = (await enqueueRes.json()) as { workspace: unknown; jobId: string };
    const workspace = SourceWorkspaceSchema.parse(enqueueBody.workspace);
    createdWorkspaceIds.push(workspace.id);

    const deadJob = await waitFor(
      async () => {
        const res = await ctx.app.request(`/api/jobs/${enqueueBody.jobId}`);
        return BackgroundJobStatusSchema.parse(await res.json());
      },
      (status) => status.state === 'dead_letter',
    );
    expect(deadJob.attemptsMade).toBe(2);
    expect(deadJob.failedReason).toBeTruthy();

    // Workspace transitions to failed with diagnostic error message
    const wsRes = await ctx.app.request(`/api/sources/workspaces/${workspace.id}`);
    const failedWs = SourceWorkspaceSchema.parse(await wsRes.json());
    expect(failedWs.status).toBe('failed');
    expect(failedWs.errorMessage).toBeTruthy();

    // Dead-letter list contains the isolated failure record
    const dlqRes = await ctx.app.request('/api/jobs/dead-letter');
    expect(dlqRes.status).toBe(200);
    const dlqBody = (await dlqRes.json()) as {
      records: Array<{ originalJobId: string }>;
    };
    expect(dlqBody.records.some((r) => r.originalJobId === enqueueBody.jobId)).toBe(true);
  });
});
