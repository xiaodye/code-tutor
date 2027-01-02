import { SyncLabSnapshotInputSchema } from '@warm-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { LabNotFoundError } from '../repositories/session.repository.js';
import type { LabService } from '../services/lab.service.js';

const UuidParamSchema = z.string().uuid();

/**
 * 创建交互课件查询与静默画布快照同步路由组（强制登录与归属校验）。
 * 课件写入统一由主 Agent 的 HTTP/SSE 回合通过工具完成，不再提供独立模型执行入口。
 * @param labService 交互课件持久化服务
 * @returns
 */
export function createLabRoutes(labService: LabService) {
  const router = new Hono<{ Variables: AuthVariables }>();

  router.use('/labs/*', requireAuth);

  router.get('/labs/:id', async (c) => {
    const user = c.get('currentUser')!;
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
    }
    try {
      const lab = await labService.getLab(id, user.id);
      return c.json(lab, 200);
    } catch (err) {
      if (err instanceof LabNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  router.patch('/labs/:id/snapshot', zValidator('json', SyncLabSnapshotInputSchema), async (c) => {
    const user = c.get('currentUser')!;
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
    }
    try {
      const updated = await labService.syncSnapshot(id, c.req.valid('json').snapshot, user.id);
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
