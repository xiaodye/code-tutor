import type { LlmStreamChunk, LlmStreamPort, LlmStreamRequest } from '@code-tutor/shared';

/** 确定性 Fake LLM 脚本单步定义 */
export interface FakeLlmScriptStep {
  /** 本步按序产出的流式事件块 */
  chunks: LlmStreamChunk[];
  /** 可选每块输出前的模拟延迟（毫秒，用于测试超时或优雅中断） */
  delayMs?: number;
  /** 可选限定匹配的调用场景，避免并发后台子调用与主对话竞态 */
  matchPurpose?: LlmStreamRequest['purpose'];
}

/**
 * Outermost testing seam for backend integration tests:
 * replaces only the external LLM stream boundary while keeping Hono routes,
 * PostgreSQL, Redis, and domain services 100% real.
 * @param script 按序或按场景消费的确定性脚本步骤
 * @returns
 */
export function createFakeLlmStream(script: FakeLlmScriptStep[]): LlmStreamPort & {
  requests: LlmStreamRequest[];
} {
  const consumed = Array.from({ length: script.length }, () => false);
  const requests: LlmStreamRequest[] = [];

  const pickNextStep = (purpose?: LlmStreamRequest['purpose']): FakeLlmScriptStep | undefined => {
    if (purpose) {
      const matchedIdx = script.findIndex((s, i) => !consumed[i] && s.matchPurpose === purpose);
      if (matchedIdx >= 0) {
        consumed[matchedIdx] = true;
        return script[matchedIdx];
      }
    }
    const nextIdx = script.findIndex((s, i) => !consumed[i] && !s.matchPurpose);
    if (nextIdx >= 0) {
      consumed[nextIdx] = true;
      return script[nextIdx];
    }
    return script[script.length - 1];
  };

  return {
    requests,
    async *stream(request: LlmStreamRequest): AsyncIterable<LlmStreamChunk> {
      requests.push(request);
      const step = pickNextStep(request.purpose);
      if (!step) {
        yield { type: 'done' };
        return;
      }

      for (const chunk of step.chunks) {
        if (request.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (step.delayMs && step.delayMs > 0) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, step.delayMs);
            request.signal?.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                reject(new DOMException('Aborted', 'AbortError'));
              },
              { once: true },
            );
          });
        }
        yield chunk;
      }
    },
  };
}
