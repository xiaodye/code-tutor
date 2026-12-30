import { SyncLabSnapshotInputSchema } from '@code-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { LabNotFoundError } from '../repositories/session.repository.js';
import type { LabService } from '../services/lab.service.js';

const UuidParamSchema = z.string().uuid();

/**
 * 创建交互课件查询与静默画布状态快照同步路由组。
 * @param labService 交互课件服务
 * @returns
 */
export function createLabRoutes(labService: LabService) {
  const router = new Hono();

  router.get('/labs/:id', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
    }
    try {
      const lab = await labService.getLab(id);
      return c.json(lab, 200);
    } catch (err) {
      if (err instanceof LabNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  router.patch('/labs/:id/snapshot', zValidator('json', SyncLabSnapshotInputSchema), async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
    }
    try {
      const updated = await labService.syncSnapshot(id, c.req.valid('json').snapshot);
      return c.json(updated, 200);
    } catch (err) {
      if (err instanceof LabNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  return router;
}
