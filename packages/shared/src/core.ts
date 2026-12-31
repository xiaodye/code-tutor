import { z } from 'zod';

/** 应用全局明暗主题枚举校验（深色 dark / 浅色 light） */
export const ThemeModeSchema = z.enum(['dark', 'light']);
/** 应用明暗主题取值类型 */
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

/** 单会话右侧活教材舞台视图模式枚举（活教材 / 交互式课件） */
export const LessonStageModeSchema = z.enum(['reading', 'lab']);
/** 单会话右侧活教材舞台视图模式类型 */
export type LessonStageMode = z.infer<typeof LessonStageModeSchema>;

/** 免 Key 内置跨学科精品演示课件 ID 枚举校验（CS + 金融/经济 + 物理） */
export const DemoIdSchema = z.enum([
  'dijkstra',
  'raft',
  'event-loop',
  'compound-interest',
  'harmonic-motion',
]);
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
  /** 综合核心状态：PostgreSQL 与 Redis 均连通为 ok，核心存储异常为 degraded */
  status: z.enum(['ok', 'degraded']),
  /** 搜索调研服务是否处于降级态（不影响核心存储与基础对话） */
  researchDegraded: z.boolean().optional(),
  /** 本次探活完成的 ISO-8601 UTC 时间戳 */
  timestamp: z.string(),
  /** 各项基础设施的逐项探活明细 */
  services: z.object({
    /** PostgreSQL 主库连通性探活结果 */
    postgres: ServiceHealthSchema,
    /** Redis 实例连通性探活结果 */
    redis: ServiceHealthSchema,
    /** 自托管 SearXNG 联网搜索服务连通性探活结果 */
    searxng: ServiceHealthSchema.optional(),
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
    /** 工具调用请求事件标识 */
    type: z.literal('tool_call'),
    /** 工具调用唯一标识（由模型或测试脚本分配） */
    id: z.string().min(1),
    /** 目标工具注册名称 */
    name: z.string().min(1),
    /** 传递给目标工具的结构化参数对象 */
    arguments: z.record(z.string(), z.unknown()),
  }),
  z.object({
    /** 工具调用参数流式增量事件标识（用于在参数生成过程中增量推送活教材章节） */
    type: z.literal('tool_call_delta'),
    /** 工具调用唯一标识 */
    id: z.string().min(1),
    /** 目标工具注册名称 */
    name: z.string().min(1),
    /** 本次新增的 JSON 参数字符串片段 */
    argsDelta: z.string(),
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
    /** 可选模型结束原因（stop / length / toolUse，用于识别输出截断） */
    stopReason: z.enum(['stop', 'length', 'toolUse']).optional(),
  }),
]);
/** LLM 流式响应块联合类型 */
export type LlmStreamChunk = z.infer<typeof LlmStreamChunkSchema>;

/** 发起一次 LLM 流式推理时的单条对话消息 */
export interface LlmStreamMessage {
  /** 消息角色（含工具结果回传角色） */
  role: 'user' | 'assistant' | 'system' | 'toolResult';
  /** 消息纯文本内容 */
  content: string;
  /** 当角色为 toolResult 时关联的调用标识 */
  toolCallId?: string;
  /** 当角色为 toolResult 时对应的工具名称 */
  toolName?: string;
  /** 当角色为 assistant 时附带的工具调用清单 */
  toolCalls?: Array<{
    /** 工具调用唯一标识 */
    id: string;
    /** 工具名称 */
    name: string;
    /** 工具入参对象 */
    arguments: Record<string, unknown>;
  }>;
}

/** LLM 调用细粒度观测场景标签枚举 */
export const LlmUsageSceneSchema = z.enum([
  'tutor',
  'lesson_create',
  'lesson_patch',
  'lab_generate',
  'lab_iterate',
  'lab_heal',
  'memory_distill',
]);
/** LLM 调用场景标签类型 */
export type LlmUsageScene = z.infer<typeof LlmUsageSceneSchema>;

/** 单个观测场景的 Token 与耗时汇总条目 Schema */
export const TokenLedgerSceneSummarySchema = z.object({
  /** 观测场景标签 */
  scene: LlmUsageSceneSchema,
  /** 累计调用次数 */
  calls: z.number().int().nonnegative(),
  /** 累计输入 Token 数 */
  inputTokens: z.number().int().nonnegative(),
  /** 累计输出 Token 数 */
  outputTokens: z.number().int().nonnegative(),
  /** 累计总 Token 数 */
  totalTokens: z.number().int().nonnegative(),
  /** 累计耗时（毫秒） */
  totalDurationMs: z.number().int().nonnegative(),
});
/** 单个场景 Token 与耗时汇总 */
export type TokenLedgerSceneSummary = z.infer<typeof TokenLedgerSceneSummarySchema>;

/** `GET /api/observability/ledger` 细粒度 Token 账本响应 Schema */
export const TokenLedgerResponseSchema = z.object({
  /** 全部场景累计总 Token 数 */
  totalTokens: z.number().int().nonnegative(),
  /** 全部场景累计总耗时（毫秒） */
  totalDurationMs: z.number().int().nonnegative(),
  /** 按场景分类汇总明细 */
  byScene: z.array(TokenLedgerSceneSummarySchema),
});
/** 细粒度 Token 账本响应体 */
export type TokenLedgerResponse = z.infer<typeof TokenLedgerResponseSchema>;

/** 发起一次 LLM 流式推理的统一入参 */
export interface LlmStreamRequest {
  /** 模型提供商标识（如 openai、anthropic、gemini、deepseek、ollama） */
  provider?: string;
  /** 目标模型标识名称（如 gpt-4.1、claude-sonnet-4-5） */
  model: string;
  /** 调用场景用途标签（主对话 / 活教材撰写与修订 / 课件生成与迭代 / 自修复 / 记忆蒸馏） */
  purpose?: LlmUsageScene;
  /** 可选系统级提示词 */
  systemPrompt?: string;
  /** 按时间顺序排列的对话消息列表 */
  messages: LlmStreamMessage[];
  /** 可选暴露给模型的工具名称清单 */
  toolNames?: string[];
  /** 用于级联优雅中断模型流式调用的 AbortSignal */
  signal?: AbortSignal;
}

/** 后端最外层 LLM 流式调用端口（测试时仅在此边界注入确定性 Fake Stream） */
export interface LlmStreamPort {
  /** 发起一次模型流式调用并按顺序产出结构化增量块 */
  stream(request: LlmStreamRequest): AsyncIterable<LlmStreamChunk>;
}
