import {
  HealLabInputSchema,
  RestoreLabVersionInputSchema,
  SyncLabSnapshotInputSchema,
  type TutorSseEnvelope,
} from '@code-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { formatSseFrame } from '../redis/sse-bus.js';
import { LabNotFoundError } from '../repositories/session.repository.js';
import type { LabService } from '../services/lab.service.js';

const UuidParamSchema = z.string().uuid();

/**
 * 创建交互课件查询、静默状态快照同步与 Self-Healing 自动修复路由组。
 * @param labService 交互课件生成与自修复服务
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

  router.get('/labs/:id/versions', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
    }
    try {
      const versions = await labService.listLabVersions(id);
      return c.json(versions, 200);
    } catch (err) {
      if (err instanceof LabNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  router.post(
    '/labs/:id/versions/restore',
    zValidator('json', RestoreLabVersionInputSchema),
    async (c) => {
      const id = c.req.param('id');
      if (!UuidParamSchema.safeParse(id).success) {
        return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
      }
      try {
        const restored = await labService.restoreLabVersion(id, c.req.valid('json').version);
        return c.json(restored, 200);
      } catch (err) {
        if (err instanceof LabNotFoundError) {
          return c.json({ code: err.code, message: err.message }, 404);
        }
        throw err;
      }
    },
  );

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

  router.post('/labs/:id/heal', zValidator('json', HealLabInputSchema), async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
    }

    const input = c.req.valid('json');
    const wantsSse = (c.req.header('Accept') ?? '').includes('text/event-stream');

    if (!wantsSse) {
      try {
        const result = await labService.healLab(id, input, undefined, c.req.raw.signal);
        return c.json(result, result.circuitBroken ? 409 : 200);
      } catch (err) {
        if (err instanceof LabNotFoundError) {
          return c.json({ code: err.code, message: err.message }, 404);
        }
        throw err;
      }
    }

    // SSE 实时自修复流：将 lab_healing_status 与 lab_healed 实时推回前端热替换沙箱 srcDoc
    let labSessionId = id;
    try {
      const existing = await labService.getLab(id);
      labSessionId = existing.sessionId;
    } catch (err) {
      if (err instanceof LabNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let seq = 0;
        void (async () => {
          try {
            await labService.healLab(
              id,
              input,
              (payload) => {
                seq += 1;
                const envelope: TutorSseEnvelope = {
                  id: `heal-${Date.now()}-${seq}`,
                  turnId: id,
                  sessionId: labSessionId,
                  timestamp: new Date().toISOString(),
                  payload,
                };
                controller.enqueue(encoder.encode(formatSseFrame(envelope)));
              },
              c.req.raw.signal,
            );
          } catch (err) {
            seq += 1;
            const envelope: TutorSseEnvelope = {
              id: `heal-err-${Date.now()}-${seq}`,
              turnId: id,
              sessionId: labSessionId,
              timestamp: new Date().toISOString(),
              payload: {
                type: 'error',
                code: 'LAB_HEAL_ERROR',
                message: err instanceof Error ? err.message : String(err),
              },
            };
            controller.enqueue(encoder.encode(formatSseFrame(envelope)));
          } finally {
            try {
              controller.close();
            } catch {
              // Ignore stream close race on client abort.
            }
          }
        })();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  });

  return router;
}
