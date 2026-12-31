import { z } from 'zod';

/** 应用全局明暗主题枚举校验（深色 dark / 浅色 light） */
export const ThemeModeSchema = z.enum(['dark', 'light']);
/** 应用明暗主题取值类型 */
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

/** 单会话右侧活教材舞台视图模式枚举（活教材 / 交互式课件） */
export const LessonStageModeSchema = z.enum(['reading', 'lab']);
/** 单会话右侧活教材舞台视图模式类型 */
export type LessonStageMode = z.infer<typeof LessonStageModeSchema>;

/** 免 Key 内置跨学科精品演示课件 ID 枚举校验（CS + 金融/经济 + 物理 + 天文） */
export const DemoIdSchema = z.enum([
  'dijkstra',
  'raft',
  'event-loop',
  'compound-interest',
  'harmonic-motion',
  'earth-orbit',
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
