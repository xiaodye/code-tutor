import {
  CreateConceptEdgeInputSchema,
  CreateConceptNodeInputSchema,
  UpdateConceptNodeInputSchema,
} from '@warm-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { ConceptNotFoundError, DagCycleError } from '../repositories/memory.repository.js';
import type { createMemoryService } from '../services/memory.service.js';

const UuidParamSchema = z.string().uuid();

/**
 * 提取底层 PostgreSQL 异常中的 SQLSTATE 错误码（如外键约束 23503）。
 */
function extractPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === 'string') return direct;
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === 'string') return nested;
  }
  return undefined;
}

/**
 * 创建知识掌握度图谱与 FSRS DAG 相关的 Hono HTTP 路由组（全部要求登录，仅操作当前用户图谱）。
 * @param memoryService 知识图谱应用服务
 * @returns
 */
export function createMemoryRoutes(memoryService: ReturnType<typeof createMemoryService>) {
  const router = new Hono<{ Variables: AuthVariables }>();

  router.use('/memory/*', requireAuth);

  router.get('/memory/graph', async (c) => {
    const user = c.get('currentUser')!;
    const autoSeed = c.req.query('seed') !== 'false';
    const graph = await memoryService.getGraph(user.id, { autoSeed });
    return c.json(graph, 200);
  });

  router.post('/memory/nodes', zValidator('json', CreateConceptNodeInputSchema), async (c) => {
    const user = c.get('currentUser')!;
    const input = c.req.valid('json');
    const node = await memoryService.createNode(user.id, input);
    return c.json(node, 201);
  });

  router.post('/memory/edges', zValidator('json', CreateConceptEdgeInputSchema), async (c) => {
    const user = c.get('currentUser')!;
    const input = c.req.valid('json');
    try {
      const edge = await memoryService.createEdge(user.id, input);
      return c.json(edge, 201);
    } catch (err) {
      if (err instanceof DagCycleError) {
        return c.json({ code: err.code, message: err.message }, 409);
      }
      if (err instanceof ConceptNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      if (extractPgErrorCode(err) === '23503') {
        return c.json({ code: 'CONCEPT_NOT_FOUND', message: '依赖边引用的概念节点不存在。' }, 404);
      }
      throw err;
    }
  });

  router.patch('/memory/nodes/:id', zValidator('json', UpdateConceptNodeInputSchema), async (c) => {
    const user = c.get('currentUser')!;
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_CONCEPT_ID', message: '概念节点 ID 必须为合法 UUID。' }, 400);
    }
    const input = c.req.valid('json');
    try {
      const updated = await memoryService.updateNode(user.id, id, input);
      return c.json(updated, 200);
    } catch (err) {
      if (err instanceof ConceptNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  return router;
}
