import { describe, expect, it } from 'vitest';
import {
  HealthResponseSchema,
  LessonChangeKindSchema,
  LessonDocumentSchema,
  LessonStageModeSchema,
  ModelConfigSchema,
  ModelProviderSchema,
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

  it('rejects invalid lesson stage mode or theme values', () => {
    expect(LessonStageModeSchema.safeParse('reading').success).toBe(true);
    expect(LessonStageModeSchema.safeParse('lab').success).toBe(true);
    expect(LessonStageModeSchema.safeParse('split').success).toBe(false);
    expect(LessonStageModeSchema.safeParse('memory').success).toBe(false);
    expect(LessonStageModeSchema.safeParse('source').success).toBe(false);
    expect(ThemeModeSchema.safeParse('dark').success).toBe(true);
    expect(ThemeModeSchema.safeParse('sepia').success).toBe(false);
  });

  it('validates a structured living textbook document', () => {
    const parsed = LessonDocumentSchema.parse({
      id: 'lesson-1',
      sessionId: 'dijkstra',
      title: 'Dijkstra 与 A* 最短路',
      sections: [
        {
          sectionId: 'relaxation',
          title: '边松弛与贪心不变量',
          level: 2,
          markdown: '核心递推公式 $g(v) = \\min(g(v), g(u) + w(u,v))$ [1]。',
        },
      ],
      citations: [
        {
          index: 1,
          title: 'CLRS Shortest Paths',
          url: 'https://mitpress.mit.edu/9780262046305/',
          domain: 'mitpress.mit.edu',
        },
      ],
      status: 'ready',
      updatedAt: '2026-12-31T00:00:00.000Z',
    });

    expect(parsed.sections[0]?.sectionId).toBe('relaxation');
    expect(parsed.citations[0]?.index).toBe(1);
    expect(LessonChangeKindSchema.safeParse('undone').success).toBe(false);
  });

  it('accepts only the four Pi provider ids and rejects removed legacy values', () => {
    expect(ModelProviderSchema.options).toEqual(['openai', 'anthropic', 'google', 'deepseek']);
    expect(ModelProviderSchema.safeParse('openai').success).toBe(true);
    expect(ModelProviderSchema.safeParse('anthropic').success).toBe(true);
    expect(ModelProviderSchema.safeParse('google').success).toBe(true);
    expect(ModelProviderSchema.safeParse('deepseek').success).toBe(true);
    expect(ModelProviderSchema.safeParse('gemini').success).toBe(false);
    expect(ModelProviderSchema.safeParse('ollama').success).toBe(false);

    expect(
      ModelConfigSchema.safeParse({ provider: 'google', model: 'gemini-2.5-pro', apiKey: 'sk-x' })
        .success,
    ).toBe(true);
    expect(
      ModelConfigSchema.safeParse({ provider: 'gemini', model: 'gemini-2.5-pro', apiKey: 'sk-x' })
        .success,
    ).toBe(false);
    expect(
      ModelConfigSchema.safeParse({ provider: 'ollama', model: 'qwen2.5-coder:14b' }).success,
    ).toBe(false);
  });
});
