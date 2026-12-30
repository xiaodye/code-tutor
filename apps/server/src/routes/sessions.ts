import {
  CreateSessionInputSchema,
  CreateTurnInputSchema,
  type TutorSseEnvelope,
} from '@code-tutor/shared';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { formatSseFrame, isTerminalSsePayload, type SseEventBus } from '../redis/sse-bus.js';
import {
  SessionNotFoundError,
  type SessionRepository,
} from '../repositories/session.repository.js';
import type { TutorService } from '../services/tutor.service.js';

const UuidParamSchema = z.string().uuid();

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

      unsubscribe = sseBus.subscribe(turnId, (env) => {
        if (!replayDone) {
          bufferedLive.push(env);
        } else {
          emitEnvelope(env);
        }
      });

      requestSignal?.addEventListener('abort', closeStream, { once: true });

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
  tutorService: TutorService;
  sseBus: SseEventBus;
}) {
  const router = new Hono();

  router.get('/sessions', async (c) => {
    const sessions = await deps.sessionRepo.listSessions();
    return c.json({ sessions }, 200);
  });

  router.post('/sessions', zValidator('json', CreateSessionInputSchema), async (c) => {
    const session = await deps.sessionRepo.createSession(c.req.valid('json'));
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
