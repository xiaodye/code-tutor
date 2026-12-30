import { z } from 'zod';
import { BridgeSnapshotSchema, MilestoneKindSchema } from './bridge.js';

/** 支持的大模型提供商枚举（含本地 Ollama） */
export const ModelProviderSchema = z.enum(['openai', 'anthropic', 'gemini', 'deepseek', 'ollama']);
/** 大模型提供商标识类型 */
export type ModelProvider = z.infer<typeof ModelProviderSchema>;

/** 模型调用配置 Schema（随实时对话请求传递，不强制落盘密钥） */
export const ModelConfigSchema = z.object({
  /** 目标模型提供商标识 */
  provider: ModelProviderSchema,
  /** 具体模型名称（如 gpt-4.1、claude-sonnet-4-5、qwen2.5-coder:14b） */
  model: z.string().min(1).max(160),
  /** 提供商 API Key（本地 Ollama 可留空） */
  apiKey: z.string().max(512).optional(),
  /** 可选自定义兼容接口地址（例如本地 Ollama 端口或代理网关） */
  baseUrl: z.string().url().optional(),
});
/** 模型调用配置对象 */
export type ModelConfig = z.infer<typeof ModelConfigSchema>;

/** 对话回合执行状态枚举 */
export const TurnStatusSchema = z.enum(['streaming', 'completed', 'aborted', 'error']);
/** 对话回合执行状态类型 */
export type TurnStatus = z.infer<typeof TurnStatusSchema>;

/** 单次工具调用执行记录 Schema（持久化到回合记录中以便历史回看） */
export const TurnToolCallRecordSchema = z.object({
  /** 工具调用唯一标识 */
  toolCallId: z.string().min(1),
  /** 工具注册名称 */
  toolName: z.string().min(1),
  /** 工具调用结果简要摘要 */
  summary: z.string(),
  /** 工具执行是否发生异常 */
  isError: z.boolean(),
});
/** 单次工具调用记录 */
export type TurnToolCallRecord = z.infer<typeof TurnToolCallRecordSchema>;

/** 学习会话单条回合消息记录 Schema */
export const TurnRecordSchema = z.object({
  /** 回合消息主键（UUID） */
  id: z.string().uuid(),
  /** 所属学习会话主键（UUID） */
  sessionId: z.string().uuid(),
  /** 回合发送者角色（user / assistant / milestone） */
  role: z.enum(['user', 'assistant', 'milestone']),
  /** 正文内容 */
  content: z.string(),
  /** 模型思考过程文本（无思考时为空字符串） */
  thinking: z.string(),
  /** 当前回合执行状态 */
  status: TurnStatusSchema,
  /** 本回合触发的工具调用摘要清单 */
  toolCalls: z.array(TurnToolCallRecordSchema),
  /** 本回合关联的交互课件 ID（后续切片扩展） */
  labId: z.string().uuid().nullable(),
  /** 若为里程碑唤醒回合，记录对应里程碑类型 */
  milestoneKind: MilestoneKindSchema.nullable(),
  /** 发起本回合时附带的画布状态快照 */
  snapshot: BridgeSnapshotSchema.nullable(),
  /** 回合创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string(),
  /** 回合最近更新时间（ISO-8601 UTC 字符串） */
  updatedAt: z.string(),
});
/** 学习会话回合记录 */
export type TurnRecord = z.infer<typeof TurnRecordSchema>;

/** 学习会话元数据 Schema */
export const LearningSessionSchema = z.object({
  /** 会话主键（UUID） */
  id: z.string().uuid(),
  /** 会话展示标题 */
  title: z.string().min(1),
  /** 会话最近使用的模型提供商标识 */
  modelProvider: ModelProviderSchema.nullable(),
  /** 会话最近使用的模型名称 */
  modelName: z.string().nullable(),
  /** 会话创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string(),
  /** 会话最近更新时间（ISO-8601 UTC 字符串） */
  updatedAt: z.string(),
});
/** 学习会话元数据 */
export type LearningSession = z.infer<typeof LearningSessionSchema>;

/** 创建新学习会话入参 Schema */
export const CreateSessionInputSchema = z.object({
  /** 会话初始标题（默认“新学习会话”） */
  title: z.string().min(1).max(120).default('新学习会话'),
  /** 可选初始绑定的模型提供商 */
  modelProvider: ModelProviderSchema.optional(),
  /** 可选初始绑定的模型名称 */
  modelName: z.string().min(1).max(160).optional(),
});
/** 创建新学习会话入参 */
export type CreateSessionInput = z.infer<typeof CreateSessionInputSchema>;

/** 单个学习会话详情响应 Schema（含按时间正序排列的历史回合） */
export const SessionDetailResponseSchema = z.object({
  /** 会话基础元数据 */
  session: LearningSessionSchema,
  /** 按时间正序排列的历史回合消息列表 */
  turns: z.array(TurnRecordSchema),
});
/** 学习会话详情响应 */
export type SessionDetailResponse = z.infer<typeof SessionDetailResponseSchema>;

/** 发起一轮实时私教对话请求入参 Schema */
export const CreateTurnInputSchema = z.object({
  /** 学习者本轮提问文本 */
  message: z.string().min(1).max(8000),
  /** 本轮推理使用的模型配置 */
  modelConfig: ModelConfigSchema,
  /** 前端最近一次静默同步的交互课件画布状态快照（可选） */
  snapshot: BridgeSnapshotSchema.optional(),
});
/** 发起对话回合入参 */
export type CreateTurnInput = z.infer<typeof CreateTurnInputSchema>;

/** 结构化 SSE 流式事件载荷联合 Schema */
export const TutorSsePayloadSchema = z.discriminatedUnion('type', [
  z.object({
    /** 回合启动事件 */
    type: z.literal('turn_started'),
    /** 后端生成的助手回合 UUID */
    turnId: z.string().uuid(),
    /** 所属会话 UUID */
    sessionId: z.string().uuid(),
    /** 关联的用户输入回合 UUID */
    userTurnId: z.string().uuid(),
  }),
  z.object({
    /** 模型思考过程文本增量事件 */
    type: z.literal('thinking_delta'),
    /** 新增思考文本片段 */
    delta: z.string(),
  }),
  z.object({
    /** 私教正文回复文本增量事件 */
    type: z.literal('text_delta'),
    /** 新增回复正文片段 */
    delta: z.string(),
  }),
  z.object({
    /** 工具开始执行事件 */
    type: z.literal('tool_start'),
    /** 工具调用唯一标识 */
    toolCallId: z.string(),
    /** 工具注册名称 */
    toolName: z.string(),
    /** 面向前端展示的中文工具状态标签 */
    label: z.string(),
  }),
  z.object({
    /** 工具执行结束事件 */
    type: z.literal('tool_end'),
    /** 工具调用唯一标识 */
    toolCallId: z.string(),
    /** 工具注册名称 */
    toolName: z.string(),
    /** 面向前端展示的精简执行摘要 */
    summary: z.string(),
    /** 是否执行出错 */
    isError: z.boolean(),
  }),
  z.object({
    /** Token 用量上报事件 */
    type: z.literal('usage'),
    /** 输入 Token 数量 */
    inputTokens: z.number().int().nonnegative(),
    /** 输出 Token 数量 */
    outputTokens: z.number().int().nonnegative(),
  }),
  z.object({
    /** 回合正常完成事件 */
    type: z.literal('turn_completed'),
    /** 已完成的助手回合 UUID */
    turnId: z.string().uuid(),
    /** 最终完整正文 */
    text: z.string(),
    /** 最终完整思考文本 */
    thinking: z.string(),
  }),
  z.object({
    /** 回合被用户点击“停止”优雅中断事件 */
    type: z.literal('turn_aborted'),
    /** 被中断的助手回合 UUID */
    turnId: z.string().uuid(),
    /** 中断前已生成的保留正文内容 */
    partialText: z.string(),
  }),
  z.object({
    /** 流式执行异常事件 */
    type: z.literal('error'),
    /** 机器可读错误码 */
    code: z.string(),
    /** 面向用户的错误说明 */
    message: z.string(),
  }),
]);
/** 结构化 SSE 事件载荷联合类型 */
export type TutorSsePayload = z.infer<typeof TutorSsePayloadSchema>;

/** 经由 Redis Stream 持久化与重放的统一 SSE 事件信封 Schema */
export const TutorSseEnvelopeSchema = z.object({
  /** Redis Stream 单调递增事件 ID（同时作为 SSE id 与 Last-Event-ID 游标） */
  id: z.string().min(1),
  /** 关联回合 UUID */
  turnId: z.string().uuid(),
  /** 关联会话 UUID */
  sessionId: z.string().uuid(),
  /** 事件产生时间戳（ISO-8601 UTC 字符串） */
  timestamp: z.string(),
  /** 具体结构化事件载荷 */
  payload: TutorSsePayloadSchema,
});
/** SSE 事件信封类型 */
export type TutorSseEnvelope = z.infer<typeof TutorSseEnvelopeSchema>;
