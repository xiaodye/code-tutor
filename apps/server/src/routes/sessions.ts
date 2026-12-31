import {
  CreateSessionInputSchema,
  CreateTurnInputSchema,
  RestoreLessonRevisionInputSchema,
  type TutorSseEnvelope,
} from '@code-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { formatSseFrame, isTerminalSsePayload, type SseEventBus } from '../redis/sse-bus.js';
import { LessonNotFoundError, type LessonRepository } from '../repositories/lesson.repository.js';
import {
  SessionNotFoundError,
  type SessionRepository,
} from '../repositories/session.repository.js';
import type { TutorService } from '../services/tutor.service.js';

const UuidParamSchema = z.string().uuid();

const UpdateSessionPatchSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  activeLabId: z.string().uuid().nullable().optional(),
});

/**
 * 构建基于 Redis Stream 的直接透传 SSE ReadableStream：
 * 先按 `lastEventId` 补发历史事件，若回合仍在执行则持续订阅实时增量直至终态或客户端断开。
 * @param sseBus Redis Stream SSE 事件总线
 * @param turnId 目标回合 UUID
 * @param lastEventId 断线重连携带的游标（首次流式读取时为空）
 * @param requestSignal 客户端 HTTP 连接中止信号
 * @returns
 */
function createTurnSseResponse(
  sseBus: SseEventBus,
  turnId: string,
  lastEventId?: string | null,
  requestSignal?: AbortSignal,
): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const emittedIds = new Set<string>();
      const bufferedLive: TutorSseEnvelope[] = [];
      let replayDone = false;
      let unsubscribe: (() => void) | null = null;
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

      const closeStream = () => {
        if (closed) return;
        closed = true;
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        unsubscribe?.();
        unsubscribe = null;
        try {
          controller.close();
        } catch {
          // Stream already closed by client disconnect.
        }
      };

      const emitEnvelope = (env: TutorSseEnvelope) => {
        if (closed || emittedIds.has(env.id)) return;
        emittedIds.add(env.id);
        try {
          controller.enqueue(encoder.encode(formatSseFrame(env)));
        } catch {
          closeStream();
          return;
        }
        if (isTerminalSsePayload(env.payload)) {
          closeStream();
        }
      };

      // 先注册实时订阅避免重放期间漏收并发写入的事件
      unsubscribe = sseBus.subscribe(turnId, (env) => {
        if (!replayDone) {
          bufferedLive.push(env);
        } else {
          emitEnvelope(env);
        }
      });

      requestSignal?.addEventListener('abort', closeStream, { once: true });

      // 定时发送 SSE 注释心跳保活
      heartbeatTimer = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          closeStream();
        }
      }, 15_000);

      void (async () => {
        try {
          const missed = await sseBus.readAfter(turnId, lastEventId);
          for (const env of missed) {
            emitEnvelope(env);
          }

          replayDone = true;
          for (const env of bufferedLive) {
            emitEnvelope(env);
          }
          bufferedLive.length = 0;

          // 若重放已结束且回合不再活跃，直接优雅结束 SSE 流
          if (!closed && !sseBus.isActive(turnId)) {
            closeStream();
          }
        } catch {
          closeStream();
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
      'X-Turn-Id': turnId,
    },
  });
}

/**
 * 创建学习会话管理、实时 Pi 私教 SSE 流式对话、断线重放与优雅中断 Hono 路由组。
 * @param deps 会话仓储、Pi 私教服务与 Redis Stream SSE 总线
 * @returns
 */
export function createSessionRoutes(deps: {
  sessionRepo: SessionRepository;
  lessonRepo?: LessonRepository;
  tutorService: TutorService;
  sseBus: SseEventBus;
}) {
  const router = new Hono();

  router.get('/sessions', async (c) => {
    const sessions = await deps.sessionRepo.listSessions();
    return c.json({ sessions }, 200);
  });

  router.post('/sessions', zValidator('json', CreateSessionInputSchema), async (c) => {
    const input = c.req.valid('json');
    const session = await deps.sessionRepo.createSession(input);
    return c.json(session, 201);
  });

  router.get('/sessions/:id', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_SESSION_ID', message: '会话 ID 必须为合法 UUID。' }, 400);
    }
    try {
      const detail = await deps.sessionRepo.getSessionDetail(id);
      return c.json(detail, 200);
    } catch (err) {
      if (err instanceof SessionNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  router.patch('/sessions/:id', zValidator('json', UpdateSessionPatchSchema), async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_SESSION_ID', message: '会话 ID 必须为合法 UUID。' }, 400);
    }
    try {
      const updated = await deps.sessionRepo.updateSession(id, c.req.valid('json'));
      return c.json(updated, 200);
    } catch (err) {
      if (err instanceof SessionNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  router.delete('/sessions/:id', async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_SESSION_ID', message: '会话 ID 必须为合法 UUID。' }, 400);
    }
    deps.tutorService.abortSessionTurns(id);
    const deleted = await deps.sessionRepo.deleteSession(id);
    if (!deleted) {
      const err = new SessionNotFoundError(id);
      return c.json({ code: err.code, message: err.message }, 404);
    }
    return c.json({ deleted: true, id }, 200);
  });

  router.post(
    '/sessions/:id/lesson/restore',
    zValidator('json', RestoreLessonRevisionInputSchema),
    async (c) => {
      const id = c.req.param('id');
      if (!UuidParamSchema.safeParse(id).success) {
        return c.json({ code: 'INVALID_SESSION_ID', message: '会话 ID 必须为合法 UUID。' }, 400);
      }
      if (!deps.lessonRepo) {
        return c.json({ code: 'LESSON_UNAVAILABLE', message: '活教材存储服务未启用。' }, 503);
      }
      try {
        const input = c.req.valid('json');
        const restored = await deps.lessonRepo.restoreRevision(id, input.version);
        const revisions = await deps.lessonRepo.listRevisions(id);
        return c.json(
          {
            lesson: restored.lesson,
            revision: restored.revision,
            revisions,
            affectedSectionIds: restored.affectedSectionIds,
          },
          200,
        );
      } catch (err) {
        if (err instanceof LessonNotFoundError) {
          return c.json({ code: err.code, message: err.message }, 404);
        }
        throw err;
      }
    },
  );

  router.post('/sessions/:id/turns', zValidator('json', CreateTurnInputSchema), async (c) => {
    const id = c.req.param('id');
    if (!UuidParamSchema.safeParse(id).success) {
      return c.json({ code: 'INVALID_SESSION_ID', message: '会话 ID 必须为合法 UUID。' }, 400);
    }
    const input = c.req.valid('json');
    if (!input.message?.trim() && !input.milestone) {
      return c.json(
        { code: 'EMPTY_TURN_INPUT', message: '提问消息与里程碑事件不能同时为空。' },
        400,
      );
    }

    try {
      const started = await deps.tutorService.startTurn(id, input);
      return createTurnSseResponse(deps.sseBus, started.turnId, null, c.req.raw.signal);
    } catch (err) {
      if (err instanceof SessionNotFoundError) {
        return c.json({ code: err.code, message: err.message }, 404);
      }
      throw err;
    }
  });

  router.get('/turns/:turnId/stream', async (c) => {
    const turnId = c.req.param('turnId');
    if (!UuidParamSchema.safeParse(turnId).success) {
      return c.json({ code: 'INVALID_TURN_ID', message: '回合 ID 必须为合法 UUID。' }, 400);
    }

    const turn = await deps.sessionRepo.getTurnById(turnId);
    if (!turn) {
      return c.json({ code: 'TURN_NOT_FOUND', message: `未找到回合：${turnId}` }, 404);
    }

    const lastEventId = c.req.header('Last-Event-ID') ?? c.req.query('lastEventId') ?? null;
    return createTurnSseResponse(deps.sseBus, turnId, lastEventId, c.req.raw.signal);
  });

  router.post('/turns/:turnId/abort', async (c) => {
    const turnId = c.req.param('turnId');
    if (!UuidParamSchema.safeParse(turnId).success) {
      return c.json({ code: 'INVALID_TURN_ID', message: '回合 ID 必须为合法 UUID。' }, 400);
    }
    const result = await deps.tutorService.abortTurn(turnId);
    if (result.status === 'not_found') {
      return c.json({ code: 'TURN_NOT_FOUND', message: `未找到回合：${turnId}` }, 404);
    }
    return c.json(result, 200);
  });

  return router;
}
