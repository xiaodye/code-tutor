import { ImportGithubRepoInputSchema, MountLocalSourceInputSchema } from '@code-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import type { JobService } from '../queue/job.service.js';
import { InvalidGithubUrlError } from '../queue/source-import.worker.js';
import { WorkspaceNotFoundError } from '../repositories/source.repository.js';
import { PathTraversalError, UnsupportedSourceFileError } from '../services/source-security.js';
import { WorkspaceNotReadyError, type SourceService } from '../services/source.service.js';

const UuidParamSchema = z.string().uuid();

function mapSourceErrorStatus(err: unknown): {
  status: 400 | 403 | 404 | 409 | 422;
  code: string;
  message: string;
} | null {
  if (err instanceof PathTraversalError) {
    return { status: 403, code: err.code, message: err.message };
  }
  if (err instanceof WorkspaceNotFoundError) {
    return { status: 404, code: err.code, message: err.message };
  }
  if (err instanceof WorkspaceNotReadyError) {
    return { status: 409, code: err.code, message: err.message };
  }
  if (err instanceof UnsupportedSourceFileError) {
    return { status: 422, code: err.code, message: err.message };
  }
  if (err instanceof InvalidGithubUrlError) {
    return { status: 400, code: err.code, message: err.message };
  }
  if (err && typeof err === 'object' && (err as { code?: string }).code === 'ENOENT') {
    return { status: 404, code: 'FILE_NOT_FOUND', message: '目标源码文件或目录不存在。' };
  }
  return null;
}

/**
 * 创建本地源码安全挂载、AST 符号大纲、源码检索与 GitHub BullMQ 异步克隆路由组。
 * @param deps 源码导航服务与 BullMQ 异步任务服务
 * @returns
 */
export function createSourceRoutes(deps: { sourceService: SourceService; jobService: JobService }) {
  const router = new Hono();

  router.get('/sources/workspaces', async (c) => {
    const workspaces = await deps.sourceService.listWorkspaces();
    return c.json({ workspaces }, 200);
  });

  router.get('/sources/workspaces/:id', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_WORKSPACE_ID', message: '工作区 ID 必须为合法 UUID。' }, 400);
    }
    try {
      const workspace = await deps.sourceService.getWorkspace(id);
      return c.json(workspace, 200);
    } catch (err) {
      const mapped = mapSourceErrorStatus(err);
      if (mapped) return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
      throw err;
    }
  });

  router.post('/sources/local', zValidator('json', MountLocalSourceInputSchema), async (c) => {
    try {
      const workspace = await deps.sourceService.mountLocalDirectory(c.req.valid('json'));
      return c.json(workspace, 201);
    } catch (err) {
      const mapped = mapSourceErrorStatus(err);
      if (mapped) return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
      return c.json(
        {
          code: 'LOCAL_MOUNT_FAILED',
          message: err instanceof Error ? err.message : '挂载本地目录失败',
        },
        400,
      );
    }
  });

  router.post('/sources/github', zValidator('json', ImportGithubRepoInputSchema), async (c) => {
    try {
      const result = await deps.jobService.enqueueGithubImport(c.req.valid('json'));
      return c.json(result, 202);
    } catch (err) {
      const mapped = mapSourceErrorStatus(err);
      if (mapped) return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
      throw err;
    }
  });

  router.get('/sources/workspaces/:id/tree', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_WORKSPACE_ID', message: '工作区 ID 必须为合法 UUID。' }, 400);
    }
    const subPath = c.req.query('path') ?? '';
    try {
      const tree = await deps.sourceService.getDirectoryTree(id, subPath);
      return c.json({ tree }, 200);
    } catch (err) {
      const mapped = mapSourceErrorStatus(err);
      if (mapped) return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
      throw err;
    }
  });

  router.get('/sources/workspaces/:id/symbols', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_WORKSPACE_ID', message: '工作区 ID 必须为合法 UUID。' }, 400);
    }
    const filePath = c.req.query('path') ?? '';
    if (!filePath.trim()) {
      return c.json({ code: 'MISSING_PATH', message: '必须提供查询参数 path。' }, 400);
    }
    try {
      const outline = await deps.sourceService.getFileSymbols(id, filePath);
      return c.json(outline, 200);
    } catch (err) {
      const mapped = mapSourceErrorStatus(err);
      if (mapped) return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
      throw err;
    }
  });

  router.get('/sources/workspaces/:id/file', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_WORKSPACE_ID', message: '工作区 ID 必须为合法 UUID。' }, 400);
    }
    const filePath = c.req.query('path') ?? '';
    if (!filePath.trim()) {
      return c.json({ code: 'MISSING_PATH', message: '必须提供查询参数 path。' }, 400);
    }
    const startRaw = c.req.query('startLine');
    const endRaw = c.req.query('endLine');
    const startLine = startRaw ? Math.max(1, Number.parseInt(startRaw, 10) || 1) : 1;
    const endLine = endRaw
      ? Math.max(startLine, Number.parseInt(endRaw, 10) || startLine)
      : undefined;

    try {
      const content = await deps.sourceService.readFileLines(id, filePath, startLine, endLine);
      return c.json(content, 200);
    } catch (err) {
      const mapped = mapSourceErrorStatus(err);
      if (mapped) return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
      throw err;
    }
  });

  router.get('/sources/workspaces/:id/search', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_WORKSPACE_ID', message: '工作区 ID 必须为合法 UUID。' }, 400);
    }
    const query = c.req.query('q') ?? '';
    if (!query.trim()) {
      return c.json({ matches: [] }, 200);
    }
    try {
      const matches = await deps.sourceService.searchFiles(id, query);
      return c.json({ matches }, 200);
    } catch (err) {
      const mapped = mapSourceErrorStatus(err);
      if (mapped) return c.json({ code: mapped.code, message: mapped.message }, mapped.status);
      throw err;
    }
  });

  router.get('/jobs/dead-letter', async (c) => {
    const records = await deps.jobService.listDeadLetters();
    return c.json({ records }, 200);
  });

  router.get('/jobs/:jobId', async (c) => {
    const jobId = c.req.param('jobId');
    const status = await deps.jobService.getJobStatus(jobId);
    if (!status) {
      return c.json({ code: 'JOB_NOT_FOUND', message: `未找到后台任务：${jobId}` }, 404);
    }
    return c.json(status, 200);
  });

  return router;
}
