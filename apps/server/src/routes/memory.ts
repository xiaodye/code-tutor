import {
  CreateConceptEdgeInputSchema,
  CreateConceptNodeInputSchema,
  UpdateConceptNodeInputSchema,
} from '@code-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { ConceptNotFoundError, DagCycleError } from '../repositories/memory.repository.js';
import type { createMemoryService } from '../services/memory.service.js';

/**
 * 创建知识掌握度图谱与 FSRS DAG 相关的 Hono HTTP 路由组。
 */
export function createMemoryRoutes(memoryService: ReturnType<typeof createMemoryService>) {
  const router = new Hono();

  router.get('/memory/graph', async (c) => {
    const autoSeed = c.req.query('seed') !== 'false';
    const graph = await memoryService.getGraph({ autoSeed });
    return c.json(graph, 200);
  });

  router.post('/memory/seed-demo', async (c) => {
    const result = await memoryService.seedDemoGraph();
    return c.json(result, 200);
  });

  router.post('/memory/nodes', zValidator('json', CreateConceptNodeInputSchema), async (c) => {
    const input = c.req.valid('json');
    const node = await memoryService.createNode(input);
    return c.json(node, 201);
  });

  router.post('/memory/edges', zValidator('json', CreateConceptEdgeInputSchema), async (c) => {
    const input = c.req.valid('json');
    try {
      const edge = await memoryService.createEdge(input);
      return c.json(edge, 201);
    } catch (err) {
      if (err instanceof DagCycleError) {
        return c.json({ code: err.code, message: err.message }, 409);
      }
      throw err;
    }
  });

  router.patch('/memory/nodes/:id', zValidator('json', UpdateConceptNodeInputSchema), async (c) => {
    const id = c.req.param('id');
    const input = c.req.valid('json');
    try {
      const updated = await memoryService.updateNode(id, input);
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
