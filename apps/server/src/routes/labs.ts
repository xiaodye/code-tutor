import { validateLabId } from '../middleware/request-validation.js';
import {
  HealLabInputSchema,
  RegenerateLabInputSchema,
  SyncLabSnapshotInputSchema,
  type TutorSseEnvelope,
  type TutorSsePayload,
} from '@warm-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import type { LabService } from '../services/lab.service.js';

/**
 * 创建交互课件查询、静默状态快照同步与 Self-Healing 自动修复路由组（强制登录与归属校验）。
 * @param labService 交互课件生成与自修复服务
 * @returns
 */
export function createLabRoutes(labService: LabService) {
  const router = new Hono<{ Variables: AuthVariables }>();

  router.use('/labs/*', requireAuth);

  router.get('/labs/:id', validateLabId, async (c) => {
    const user = c.get('currentUser')!;
    const { id } = c.req.valid('param');
    const lab = await labService.getLab(id, user.id);
    return c.json(lab, 200);
  });

  router.patch(
    '/labs/:id/snapshot',
    zValidator('json', SyncLabSnapshotInputSchema),
    validateLabId,
    async (c) => {
      const user = c.get('currentUser')!;
      const { id } = c.req.valid('param');
      const updated = await labService.syncSnapshot(id, c.req.valid('json').snapshot, user.id);
      return c.json(updated, 200);
    },
  );

  router.post(
    '/labs/:id/regenerate',
    zValidator('json', RegenerateLabInputSchema),
    validateLabId,
    async (c) => {
      const user = c.get('currentUser')!;
      const { id } = c.req.valid('param');
      const result = await labService.regenerateLab(id, user.id, c.req.raw.signal);
      if (!result.ok) {
        return c.json(
          {
            code: 'LAB_GENERATION_FAILED',
            message: result.error,
            lab: result.lab,
          },
          422,
        );
      }
      return c.json(result.lab, 200);
    },
  );

  router.post(
    '/labs/:id/heal',
    zValidator('json', HealLabInputSchema),
    validateLabId,
    async (c) => {
      const user = c.get('currentUser')!;
      const { id } = c.req.valid('param');

      const signal = c.req.raw.signal;
      const input = c.req.valid('json');
      const repair = await labService.prepareHeal(id, user.id, input);
      if (!(c.req.header('Accept') ?? '').includes('text/event-stream')) {
        const result = await repair.run(signal);
        return c.json(result, result.circuitBroken ? 409 : 200);
      }

      const response = streamSSE(c, async (stream) => {
        const disconnect = new AbortController();
        stream.onAbort(() => disconnect.abort());
        const repairSignal = AbortSignal.any([signal, disconnect.signal]);
        let seq = 0;
        /**
         * 给课件修复进度附上事件信封并写入 SSE 流。
         * @param payload 修复进度或终态
         * @returns
         */
        const emit = async (payload: TutorSsePayload) => {
          if (repairSignal.aborted) return;
          const prefix = payload.type === 'error' ? 'heal-err' : 'heal';
          const envelope: TutorSseEnvelope = {
            id: [prefix, Date.now(), ++seq].join('-'),
            turnId: id,
            sessionId: repair.sessionId,
            timestamp: new Date().toISOString(),
            payload,
          };
          await stream.writeSSE({
            id: envelope.id,
            event: payload.type,
            data: JSON.stringify(envelope),
          });
        };
        const abortStream = () => stream.abort();
        signal.addEventListener('abort', abortStream, { once: true });
        try {
          if (signal.aborted) abortStream();
          await repair.run(repairSignal, emit);
        } catch (err) {
          await emit({
            type: 'error',
            code: 'LAB_HEAL_ERROR',
            message: err instanceof Error ? err.message : String(err),
          });
        } finally {
          signal.removeEventListener('abort', abortStream);
        }
      });
      response.headers.set('Content-Type', 'text/event-stream; charset=utf-8');
      c.header('Cache-Control', 'no-cache, no-transform');
      c.header('X-Accel-Buffering', 'no');
      return response;
    },
  );

  return router;
}
