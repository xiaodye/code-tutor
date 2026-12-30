import { z } from 'zod';

export const ThemeModeSchema = z.enum(['dark', 'light']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const StageTabSchema = z.enum(['lab', 'source', 'memory']);
export type StageTab = z.infer<typeof StageTabSchema>;

export const DemoIdSchema = z.enum(['dijkstra', 'raft', 'event-loop']);
export type DemoId = z.infer<typeof DemoIdSchema>;

export const ServiceHealthSchema = z.object({
  ok: z.boolean(),
  latencyMs: z.number().nonnegative(),
  error: z.string().optional(),
});
export type ServiceHealth = z.infer<typeof ServiceHealthSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  timestamp: z.string(),
  services: z.object({
    postgres: ServiceHealthSchema,
    redis: ServiceHealthSchema,
  }),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const LlmStreamChunkSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('thinking_delta'), text: z.string() }),
  z.object({ type: z.literal('text_delta'), text: z.string() }),
  z.object({
    type: z.literal('usage'),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
  }),
  z.object({ type: z.literal('done') }),
]);
export type LlmStreamChunk = z.infer<typeof LlmStreamChunkSchema>;

export interface LlmStreamRequest {
  model: string;
  systemPrompt?: string;
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  signal?: AbortSignal;
}

export interface LlmStreamPort {
  stream(request: LlmStreamRequest): AsyncIterable<LlmStreamChunk>;
}
