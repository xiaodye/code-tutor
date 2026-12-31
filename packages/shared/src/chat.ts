import { z } from 'zod';
import { BridgeSnapshotSchema, MilestoneKindSchema } from './bridge.js';
import {
  LessonChangeCardSchema,
  LessonChangeKindSchema,
  LessonDocumentSchema,
  LessonRevisionSummarySchema,
  LessonSelectionQuoteSchema,
  LessonStreamDeltaSchema,
} from './lesson.js';

/** 支持的大模型提供商枚举（含本地 Ollama） */
export const ModelProviderSchema = z.enum(['openai', 'anthropic', 'gemini', 'deepseek', 'ollama']);
/** 大模型提供商标识类型 */
export type ModelProvider = z.infer<typeof ModelProviderSchema>;

/** 模型调用配置 Schema（随实时对话与自修复请求传递，不强制落盘密钥） */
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

/** 交互课件当前运行状态枚举 */
export const InteractiveLabStatusSchema = z.enum(['generating', 'ready', 'healing', 'failed']);
/** 交互课件运行状态类型 */
export type InteractiveLabStatus = z.infer<typeof InteractiveLabStatusSchema>;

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

/** 调研轨迹单步执行状态枚举 */
export const ResearchStepStatusSchema = z.enum(['running', 'done', 'skipped']);
/** 调研轨迹单步执行状态类型 */
export type ResearchStepStatus = z.infer<typeof ResearchStepStatusSchema>;

/** 单条自主联网调研轨迹记录 Schema（用于 SSE 流式展示与回合持久化） */
export const ResearchStepRecordSchema = z.object({
  /** 调研步骤唯一标识（同一工具调用内用于状态原位更新） */
  stepId: z.string().min(1),
  /** 调研动作类型（search=关键词检索，fetch=网页正文抓取） */
  kind: z.enum(['search', 'fetch']),
  /** 搜索关键词或目标网页 URL */
  queryOrUrl: z.string().min(1),
  /** 可选抓取到的网页标题 */
  title: z.string().optional(),
  /** 可选来源域名 */
  domain: z.string().optional(),
  /** 当前执行状态（进行中 / 完成 / 降级跳过） */
  status: ResearchStepStatusSchema,
  /** 命中结果条数（search 步骤使用） */
  resultCount: z.number().int().nonnegative().optional(),
  /** 状态补充说明或软失败原因 */
  note: z.string().optional(),
});
/** 单条自主联网调研轨迹记录 */
export type ResearchStepRecord = z.infer<typeof ResearchStepRecordSchema>;

/** 持久化在 PostgreSQL 中的交互课件历史版本摘要 Schema */
export const InteractiveLabVersionSummarySchema = z.object({
  /** 版本快照主键（UUID） */
  id: z.string().uuid(),
  /** 所属交互课件主键（UUID） */
  labId: z.string().uuid(),
  /** 课件版本号（从 1 起递增） */
  version: z.number().int().positive(),
  /** 本次生成或增量迭代的变更说明 */
  summary: z.string(),
  /** 触发该版本的助手回合主键（可为空） */
  turnId: z.string().uuid().nullable(),
  /** 快照创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string(),
});
/** 交互课件历史版本摘要 */
export type InteractiveLabVersionSummary = z.infer<typeof InteractiveLabVersionSummarySchema>;

/** 恢复或切换交互课件历史版本入参 Schema */
export const RestoreLabVersionInputSchema = z.object({
  /** 可选目标版本号；省略时默认回退至上一历史版本 */
  version: z.number().int().positive().optional(),
});
/** 恢复交互课件版本入参 */
export type RestoreLabVersionInput = z.infer<typeof RestoreLabVersionInputSchema>;

/** 交互课件历史版本列表响应 Schema */
export const LabVersionsResponseSchema = z.object({
  /** 目标交互课件 UUID */
  labId: z.string().uuid(),
  /** 当前激活版本号 */
  currentVersion: z.number().int().positive(),
  /** 按版本号倒序排列的历史版本摘要列表 */
  versions: z.array(InteractiveLabVersionSummarySchema),
});
/** 交互课件历史版本列表响应 */
export type LabVersionsResponse = z.infer<typeof LabVersionsResponseSchema>;

/** 持久化在 PostgreSQL 中的交互式 HTML/Canvas 课件实体 Schema */
export const InteractiveLabSchema = z.object({
  /** 交互课件主键（UUID） */
  id: z.string().uuid(),
  /** 所属学习会话主键（UUID） */
  sessionId: z.string().uuid(),
  /** 生成该课件的私教回合主键（UUID，可选） */
  turnId: z.string().uuid().nullable(),
  /** 面向学习者展示的课件标题 */
  title: z.string().min(1),
  /** 锚定在活教材中的所属章节标识 */
  sectionId: z.string().min(1).default('lab'),
  /** 课件当前版本号（从 1 起递增） */
  version: z.number().int().positive().default(1),
  /** 课件对应的核心教学目标摘要 */
  objective: z.string(),
  /** 触发独立子调用生成该课件的原始需求说明 */
  prompt: z.string(),
  /** 单文件自包含 HTML/Canvas/SVG 课件源码 */
  html: z.string(),
  /** 最近一次经 TutorBridge syncState 持久化的画布状态快照 */
  snapshot: BridgeSnapshotSchema.nullable(),
  /** 当前已自动修复次数（受 maxRepairs 上限熔断约束） */
  repairCount: z.number().int().nonnegative(),
  /** 单次生成流程允许的最大自动修复次数（默认为 2） */
  maxRepairs: z.number().int().positive(),
  /** 课件当前可用状态（generating / ready / healing / failed） */
  status: InteractiveLabStatusSchema,
  /** 最近一次捕获到的沙箱运行时错误或修复失败说明 */
  lastError: z.string().nullable(),
  /** 课件创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string(),
  /** 课件最近更新时间（ISO-8601 UTC 字符串） */
  updatedAt: z.string(),
  /** 历史版本摘要列表（按版本号倒序，可选） */
  versions: z.array(InteractiveLabVersionSummarySchema).optional(),
});
/** 持久化交互式课件实体 */
export type InteractiveLab = z.infer<typeof InteractiveLabSchema>;

/** 注入主对话或列表展示的精简交互课件元数据 Schema（严禁包含冗长 HTML） */
export const InteractiveLabSummarySchema = InteractiveLabSchema.omit({ html: true });
/** 精简交互课件元数据 */
export type InteractiveLabSummary = z.infer<typeof InteractiveLabSummarySchema>;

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
  /** 本回合自主联网调研轨迹清单 */
  researchSteps: z.array(ResearchStepRecordSchema).default([]),
  /** 本回合触发的活教材/课件变更定位卡清单 */
  changeCards: z.array(LessonChangeCardSchema).default([]),
  /** 发起本回合时附带的活教材划词引用上下文 */
  selectionQuote: LessonSelectionQuoteSchema.nullable().default(null),
  /** 本回合关联或新生成的交互课件 ID */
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
  /** 当前激活的交互课件主键（UUID，无则为 null） */
  activeLabId: z.string().uuid().nullable(),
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

/** 单个学习会话详情响应 Schema（含完整历史回合与历史生成课件列表） */
export const SessionDetailResponseSchema = z.object({
  /** 会话基础元数据 */
  session: LearningSessionSchema,
  /** 按时间正序排列的历史回合消息列表 */
  turns: z.array(TurnRecordSchema),
  /** 该会话历史上生成的所有交互课件列表（含 HTML 供随时重开） */
  labs: z.array(InteractiveLabSchema),
  /** 当前会话关联的主活教材文档（无则为 null） */
  lesson: LessonDocumentSchema.nullable().default(null),
  /** 活教材修订快照摘要列表（按版本号倒序） */
  lessonRevisions: z.array(LessonRevisionSummarySchema).default([]),
});
/** 学习会话详情响应 */
export type SessionDetailResponse = z.infer<typeof SessionDetailResponseSchema>;

/** 里程碑主动唤醒载荷 Schema（由 TutorBridge emitMilestone 触发） */
export const TurnMilestoneInputSchema = z.object({
  /** 里程碑分类（lab_complete / stuck / repeated_mistake / checkpoint） */
  kind: MilestoneKindSchema,
  /** 面向私教的结构化事件摘要 */
  summary: z.string().min(1).max(1000),
  /** 里程碑触发瞬间附带的画布状态快照 */
  snapshot: BridgeSnapshotSchema.optional(),
});
/** 里程碑唤醒入参 */
export type TurnMilestoneInput = z.infer<typeof TurnMilestoneInputSchema>;

/** 发起一轮实时私教对话（或里程碑点拨）请求入参 Schema */
export const CreateTurnInputSchema = z.object({
  /** 学习者本轮提问文本（里程碑触发时可省略，由系统自动组装） */
  message: z.string().max(8000).optional(),
  /** 本轮推理使用的模型配置 */
  modelConfig: ModelConfigSchema,
  /** 前端最近一次静默同步的交互课件画布状态快照 */
  snapshot: BridgeSnapshotSchema.optional(),
  /** 当前关联的交互课件 UUID */
  labId: z.string().uuid().optional(),
  /** 若由沙箱里程碑主动唤醒，携带结构化里程碑载荷 */
  milestone: TurnMilestoneInputSchema.optional(),
  /** 若由活教材划词/选段落发起追问，携带原文与章节坐标 */
  selectionQuote: LessonSelectionQuoteSchema.optional(),
  /** 当前操作实验所属的活教材章节标识（随里程碑/对话同步） */
  sectionId: z.string().min(1).max(120).optional(),
});
/** 发起对话回合入参 */
export type CreateTurnInput = z.infer<typeof CreateTurnInputSchema>;

/** 同步交互课件静默画布快照入参 Schema */
export const SyncLabSnapshotInputSchema = z.object({
  /** 最新画布参数与实验状态快照 */
  snapshot: BridgeSnapshotSchema,
  /** 触发本次同步的简短操作标签 */
  reason: z.string().max(120).optional(),
});
/** 同步课件快照入参 */
export type SyncLabSnapshotInput = z.infer<typeof SyncLabSnapshotInputSchema>;

/** 上报沙箱运行时错误并触发 Self-Healing 修复请求入参 Schema */
export const HealLabInputSchema = z.object({
  /** 捕获到的运行时错误消息文本 */
  errorMessage: z.string().min(1).max(2000),
  /** 异常发生行号（可选） */
  line: z.number().int().optional(),
  /** 异常发生列号（可选） */
  col: z.number().int().optional(),
  /** 异常调用堆栈文本（可选） */
  stack: z.string().max(8000).optional(),
  /** 用于独立修复子调用的模型配置 */
  modelConfig: ModelConfigSchema,
  /** 是否由学习者在熔断降级后主动点击“手动重试修复”发起 */
  manualRetry: z.boolean().default(false),
});
/** 沙箱自修复请求入参 */
export type HealLabInput = z.infer<typeof HealLabInputSchema>;

/** 沙箱自修复结果响应 Schema */
export const HealLabResultSchema = z.object({
  /** 更新后的交互课件实体 */
  lab: InteractiveLabSchema,
  /** 本次修复是否成功生成新版 HTML */
  healed: z.boolean(),
  /** 是否因达到最大自动修复上限（2 次）而触发熔断 */
  circuitBroken: z.boolean(),
  /** 本次修复对应的累计尝试序号 */
  attempt: z.number().int().nonnegative(),
  /** 允许的自动修复上限次数 */
  maxAttempts: z.number().int().positive(),
  /** 修复失败或熔断时的可读错误说明 */
  error: z.string().optional(),
});
/** 沙箱自修复结果 */
export type HealLabResult = z.infer<typeof HealLabResultSchema>;

/** 结构化 SSE 流式事件载荷联合 Schema */
export const TutorSsePayloadSchema = z.discriminatedUnion('type', [
  z.object({
    /** 回合启动事件 */
    type: z.literal('turn_started'),
    /** 后端生成的助手回合 UUID */
    turnId: z.string().uuid(),
    /** 所属会话 UUID */
    sessionId: z.string().uuid(),
    /** 关联的用户或里程碑输入回合 UUID */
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
    /** 自主联网调研轨迹更新事件（按 stepId 原位合并状态） */
    type: z.literal('research_step'),
    /** 当前调研步骤记录 */
    step: ResearchStepRecordSchema,
  }),
  z.object({
    /** 活教材首轮构建实时流式增量事件 */
    type: z.literal('lesson_stream_delta'),
    /** 本次增量字段 */
    delta: LessonStreamDeltaSchema,
  }),
  z.object({
    /** 活教材初版落盘、局部修订或撤销后的完整状态广播事件 */
    type: z.literal('lesson_updated'),
    /** 最新完整活教材文档 */
    lesson: LessonDocumentSchema,
    /** 本次变更涉及的章节 sectionId 列表 */
    affectedSectionIds: z.array(z.string()),
    /** 变更动作类型 */
    changeKind: LessonChangeKindSchema,
    /** 面向用户的变更摘要 */
    summary: z.string(),
  }),
  z.object({
    /** 对话流内渲染的可点击变更定位卡事件 */
    type: z.literal('lesson_change_card'),
    /** 变更定位卡详情 */
    card: LessonChangeCardSchema,
  }),
  z.object({
    /** 文内交互实验骨架占位已创建事件（后台独立子调用异步生成中） */
    type: z.literal('lab_placeholder_created'),
    /** 处于 generating 状态的占位课件实体 */
    lab: InteractiveLabSchema,
  }),
  z.object({
    /** 独立子调用成功生成交互课件事件 */
    type: z.literal('lab_generated'),
    /** 完整持久化后的交互课件对象（前端收到后自动切换至交互课件舞台） */
    lab: InteractiveLabSchema,
  }),
  z.object({
    /** 交互课件原地增量迭代或版本回退后的热替换事件 */
    type: z.literal('lab_updated'),
    /** 更新后的完整交互课件对象（含最新版本号与可选版本列表） */
    lab: InteractiveLabSchema,
    /** 本次迭代或回退说明 */
    summary: z.string(),
  }),
  z.object({
    /** 课件自修复进度状态事件 */
    type: z.literal('lab_healing_status'),
    /** 目标课件 UUID */
    labId: z.string().uuid(),
    /** 当前修复阶段（修复中 / 已修复 / 失败降级） */
    status: z.enum(['healing', 'healed', 'failed']),
    /** 当前修复尝试序号 */
    attempt: z.number().int().nonnegative(),
    /** 自动修复最大上限 */
    maxAttempts: z.number().int().positive(),
    /** 是否已触发熔断上限 */
    circuitBroken: z.boolean().default(false),
    /** 面向前端展示的轻量状态提示 */
    message: z.string().optional(),
  }),
  z.object({
    /** 课件自修复成功并推回新版 HTML 事件 */
    type: z.literal('lab_healed'),
    /** 修复后的完整交互课件对象（用于热替换 iframe srcDoc） */
    lab: InteractiveLabSchema,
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
    /** 本回合生成或关联的交互课件 UUID */
    labId: z.string().uuid().nullable(),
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
