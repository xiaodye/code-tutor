import { TutorSseEnvelopeSchema, type TutorSseEnvelope } from '@warm-tutor/shared';

/** 持久化在 sessionStorage 中的活跃回合断点信息（用于刷新/断线后通过 Last-Event-ID 重放） */
export interface ActiveTurnResumeState {
  /** 正在流式进行的回合 UUID */
  turnId: string;
  /** 所属学习会话 UUID */
  sessionId: string;
  /** 客户端最后成功消费的 Redis Stream 事件 ID */
  lastEventId: string | null;
}

const RESUME_STORAGE_KEY = 'warm-tutor.activeTurnResume';

/**
 * 读取浏览器 `sessionStorage` 中记录的未完成回合断点信息。
 * @returns 未完成回合断点；不存在或解析失败时返回 null
 */
export function readActiveTurnResume(): ActiveTurnResumeState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveTurnResumeState>;
    if (typeof parsed.turnId === 'string' && typeof parsed.sessionId === 'string') {
      return {
        turnId: parsed.turnId,
        sessionId: parsed.sessionId,
        lastEventId: typeof parsed.lastEventId === 'string' ? parsed.lastEventId : null,
      };
    }
  } catch {
    // Ignore storage read errors.
  }
  return null;
}

/**
 * 将正在执行的回合断点游标写入 `sessionStorage`，支持页面刷新后自动断点续传。
 * @param state 当前活跃回合断点；传 null 时清除断点
 */
export function writeActiveTurnResume(state: ActiveTurnResumeState | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!state) {
      window.sessionStorage.removeItem(RESUME_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage write errors.
  }
}

/**
 * 直接消费直连 Hono 后端的 SSE `Response` 流并按帧解析结构化信封（无 BFF 中转）。
 * @param response `fetch` 返回的 `text/event-stream` 响应对象
 * @param onEnvelope 每解析出一条合法 SSE 事件信封时触发的回调
 * @param signal 可选外部中止信号
 * @returns
 */
export async function consumeSseResponse(
  response: Response,
  onEnvelope: (envelope: TutorSseEnvelope) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const lines = frame.split(/\r?\n/);
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) continue;
        try {
          const rawJson: unknown = JSON.parse(dataLines.join('\n'));
          const parsed = TutorSseEnvelopeSchema.safeParse(rawJson);
          if (parsed.success) {
            onEnvelope(parsed.data);
          }
        } catch {
          // Ignore non-JSON or heartbeat comments.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
