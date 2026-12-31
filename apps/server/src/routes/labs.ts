import {
  HealLabInputSchema,
  RegenerateLabInputSchema,
  SyncLabSnapshotInputSchema,
  type TutorSseEnvelope,
} from '@warm-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import { formatSseFrame } from '../redis/sse-bus.js';
import { LabNotFoundError } from '../repositories/session.repository.js';
import type { LabService } from '../services/lab.service.js';
import type { ModelConfigService } from '../services/model-config.service.js';

const UuidParamSchema = z.string().uuid();

/**
 * 创建交互课件查询、静默状态快照同步与 Self-Healing 自动修复路由组（强制登录与归属校验）。
 * @param labService 交互课件生成与自修复服务
 * @param modelConfigService 用户加密模型配置服务
 * @returns
 */
export function createLabRoutes(labService: LabService, modelConfigService: ModelConfigService) {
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

  router.post('/labs/:id/regenerate', zValidator('json', RegenerateLabInputSchema), async (c) => {
    const user = c.get('currentUser')!;
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
    }
    try {
      await labService.getLab(id, user.id);
    } catch (err) {
      if (err instanceof LabNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }

    const modelConfig = await modelConfigService.getDecryptedConfig(user.id);
    if (!modelConfig) {
      return c.json(
        { code: 'MODEL_CONFIG_REQUIRED', message: '请先在设置中配置大模型后再重新生成课件' },
        400,
      );
    }

    try {
      const result = await labService.regenerateLab(id, modelConfig, c.req.raw.signal, user.id);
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
    } catch (err) {
      if (err instanceof LabNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  router.post('/labs/:id/heal', zValidator('json', HealLabInputSchema), async (c) => {
    const user = c.get('currentUser')!;
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_LAB_ID', message: '课件 ID 必须为合法 UUID。' }, 400);
    }

    let existingSessionId = id;
    try {
      const existing = await labService.getLab(id, user.id);
      existingSessionId = existing.sessionId;
    } catch (err) {
      if (err instanceof LabNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }

    const modelConfig = await modelConfigService.getDecryptedConfig(user.id);
    if (!modelConfig) {
      return c.json(
        { code: 'MODEL_CONFIG_REQUIRED', message: '请先在设置中配置大模型后再触发课件修复' },
        400,
      );
    }

    const input = c.req.valid('json');
    const healPayload = { ...input, modelConfig };
    const wantsSse = (c.req.header('Accept') ?? '').includes('text/event-stream');

    if (!wantsSse) {
      try {
        const result = await labService.healLab(
          id,
          healPayload,
          undefined,
          c.req.raw.signal,
          user.id,
        );
        return c.json(result, result.circuitBroken ? 409 : 200);
      } catch (err) {
        if (err instanceof LabNotFoundError) {
          return c.json({ code: err.code, message: err.message }, 404);
        }
        throw err;
      }
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let seq = 0;
        void (async () => {
          try {
            await labService.healLab(
              id,
              healPayload,
              (payload) => {
                seq += 1;
                const envelope: TutorSseEnvelope = {
                  id: `heal-${Date.now()}-${seq}`,
                  turnId: id,
                  sessionId: existingSessionId,
                  timestamp: new Date().toISOString(),
                  payload,
                };
                controller.enqueue(encoder.encode(formatSseFrame(envelope)));
              },
              c.req.raw.signal,
              user.id,
            );
          } catch (err) {
            seq += 1;
            const envelope: TutorSseEnvelope = {
              id: `heal-err-${Date.now()}-${seq}`,
              turnId: id,
              sessionId: existingSessionId,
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
