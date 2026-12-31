import { describe, expect, it } from 'vitest';
import {
  HealthResponseSchema,
  LlmStreamChunkSchema,
  StageTabSchema,
  ThemeModeSchema,
} from '../src/index.js';

describe('shared contracts', () => {
  it('validates a healthy response payload', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      timestamp: '2026-12-31T00:00:00.000Z',
      services: {
        postgres: { ok: true, latencyMs: 3 },
        redis: { ok: true, latencyMs: 1 },
      },
    });

    expect(parsed.status).toBe('ok');
    expect(parsed.services.postgres.ok).toBe(true);
    expect(parsed.services.redis.ok).toBe(true);
  });

  it('rejects invalid stage tab or theme values', () => {
    expect(StageTabSchema.safeParse('lab').success).toBe(true);
    expect(StageTabSchema.safeParse('memory').success).toBe(true);
    expect(StageTabSchema.safeParse('source').success).toBe(false);
    expect(StageTabSchema.safeParse('unknown').success).toBe(false);
    expect(ThemeModeSchema.safeParse('dark').success).toBe(true);
    expect(ThemeModeSchema.safeParse('sepia').success).toBe(false);
  });

  it('validates LLM stream chunks at the outermost seam', () => {
    expect(LlmStreamChunkSchema.parse({ type: 'text_delta', text: 'hello' })).toEqual({
      type: 'text_delta',
      text: 'hello',
    });
    expect(
      LlmStreamChunkSchema.parse({ type: 'usage', inputTokens: 12, outputTokens: 34 }),
    ).toEqual({
      type: 'usage',
      inputTokens: 12,
      outputTokens: 34,
    });
  });
});
