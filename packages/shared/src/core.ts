import { z } from 'zod';

/** 应用全局明暗主题枚举校验（深色 dark / 浅色 light） */
export const ThemeModeSchema = z.enum(['dark', 'light']);
/** 应用明暗主题取值类型 */
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

/** 右侧动态学习舞台三标签页枚举校验（交互课件 / 源码对照 / 记忆图谱） */
export const StageTabSchema = z.enum(['lab', 'source', 'memory']);
/** 右侧动态学习舞台标签标识 */
export type StageTab = z.infer<typeof StageTabSchema>;

/** 免 Key 内置三大 CS 精品演示课件 ID 枚举校验 */
export const DemoIdSchema = z.enum(['dijkstra', 'raft', 'event-loop']);
/** 免 Key 演示课件唯一标识 */
export type DemoId = z.infer<typeof DemoIdSchema>;

/** 单个基础设施依赖（PostgreSQL / Redis）的实时探活结果 Schema */
export const ServiceHealthSchema = z.object({
  /** 探活是否成功连通 */
  ok: z.boolean(),
  /** 探活耗时（毫秒，非负整数） */
  latencyMs: z.number().nonnegative(),
  /** 探活失败时的错误原因描述 */
  error: z.string().optional(),
});
/** 单个基础设施依赖探活结果 */
export type ServiceHealth = z.infer<typeof ServiceHealthSchema>;

/** 后端 `/api/health` 健康检查接口响应契约 Schema */
export const HealthResponseSchema = z.object({
  /** 综合健康状态：全部连通为 ok，任一异常为 degraded */
  status: z.enum(['ok', 'degraded']),
  /** 本次探活完成的 ISO-8601 UTC 时间戳 */
  timestamp: z.string(),
  /** 各项核心基础设施的逐项探活明细 */
  services: z.object({
    /** PostgreSQL 主库连通性探活结果 */
    postgres: ServiceHealthSchema,
    /** Redis 实例连通性探活结果 */
    redis: ServiceHealthSchema,
  }),
});
/** 后端 `/api/health` 健康检查响应体 */
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/** 最外层 LLM 流式输出块（Fake Stream / 真实 pi-ai 接缝统一事件类型） */
export const LlmStreamChunkSchema = z.discriminatedUnion('type', [
  z.object({
    /** 思考过程文本增量标识 */
    type: z.literal('thinking_delta'),
    /** 增量思考内容片段 */
    text: z.string(),
  }),
  z.object({
    /** 回复正文文本增量标识 */
    type: z.literal('text_delta'),
    /** 增量回复正文片段 */
    text: z.string(),
  }),
  z.object({
    /** 模型 Token 用量统计事件标识 */
    type: z.literal('usage'),
    /** 本次调用消耗的输入 Token 数 */
    inputTokens: z.number().int().nonnegative(),
    /** 本次调用生成的输出 Token 数 */
    outputTokens: z.number().int().nonnegative(),
  }),
  z.object({
    /** 流式输出正常终止事件标识 */
    type: z.literal('done'),
  }),
]);
/** LLM 流式响应块联合类型 */
export type LlmStreamChunk = z.infer<typeof LlmStreamChunkSchema>;

/** 发起一次 LLM 流式推理的统一入参 */
export interface LlmStreamRequest {
  /** 目标模型标识名称（如 gpt-4.1、claude-sonnet-4-5） */
  model: string;
  /** 可选系统级提示词 */
  systemPrompt?: string;
  /** 按时间顺序排列的对话消息列表 */
  messages: Array<{
    /** 消息发送者角色 */
    role: 'user' | 'assistant' | 'system';
    /** 消息纯文本内容 */
    content: string;
  }>;
  /** 用于级联优雅中断模型流式调用的 AbortSignal */
  signal?: AbortSignal;
}

/** 后端最外层 LLM 流式调用端口（测试时仅在此边界注入确定性 Fake Stream） */
export interface LlmStreamPort {
  /** 发起一次模型流式调用并按顺序产出结构化增量块 */
  stream(request: LlmStreamRequest): AsyncIterable<LlmStreamChunk>;
}
