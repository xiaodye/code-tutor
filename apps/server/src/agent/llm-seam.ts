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
 * 创建后端集成测试最外层 LLM 确定性 Fake Stream 接缝：
 * 仅替换外部模型流边界，保持 Hono 路由、PostgreSQL、Redis 与领域服务 100% 真实运行。
 * @param script 按序或按场景消费的确定性脚本步骤
 * @returns
 */
export function createFakeLlmStream(script: FakeLlmScriptStep[]): LlmStreamPort & {
  requests: LlmStreamRequest[];
} {
  const consumed = Array.from({ length: script.length }, () => false);
  const requests: LlmStreamRequest[] = [];

  /**
   * 优先匹配带有对应 `matchPurpose` 的未消费步骤，否则按顺序取下一条通用步骤。
   * @param purpose 本次模型调用的场景标签
   * @returns
   */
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
