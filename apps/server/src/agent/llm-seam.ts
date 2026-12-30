import type { LlmStreamChunk, LlmStreamPort, LlmStreamRequest } from '@code-tutor/shared';

export interface FakeLlmScriptStep {
  chunks: LlmStreamChunk[];
  delayMs?: number;
}

/**
 * Outermost testing seam for backend integration tests:
 * replaces only the external LLM stream boundary while keeping Hono routes,
 * PostgreSQL, Redis, and domain services 100% real.
 */
export function createFakeLlmStream(script: FakeLlmScriptStep[]): LlmStreamPort & {
  requests: LlmStreamRequest[];
} {
  let cursor = 0;
  const requests: LlmStreamRequest[] = [];

  return {
    requests,
    async *stream(request: LlmStreamRequest): AsyncIterable<LlmStreamChunk> {
      requests.push(request);
      const step = script[cursor] ?? script[script.length - 1];
      cursor += 1;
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
