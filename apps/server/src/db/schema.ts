import type {
  BridgeSnapshot,
  LessonChangeCard,
  LessonCitation,
  LessonSection,
  LessonSelectionQuote,
  ResearchStepRecord,
  TurnToolCallRecord,
} from '@warm-tutor/shared';
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** 系统级键值配置表 */
export const systemSettings = pgTable('system_settings', {
  /** 配置项唯一键名 */
  key: text('key').primaryKey(),
  /** 配置项序列化文本值 */
  value: text('value').notNull(),
  /** 最近一次更新的带时区时间戳 */
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** 轻量邮箱 + 密码用户账号表 */
export const users = pgTable(
  'users',
  {
    /** 用户主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 规范化用户邮箱地址（小写 trim，全局唯一） */
    email: text('email').notNull(),
    /** 随机盐 `scrypt` 哈希后的密码字符串 */
    passwordHash: text('password_hash').notNull(),
    /** 账号创建时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** 账号最近更新时间 */
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [unique('users_email_key').on(table.email)],
);

/** 服务端 Session 登录凭证表（仅存储随机 Token 的 SHA-256 哈希） */
export const userSessions = pgTable(
  'user_sessions',
  {
    /** Session 记录主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 所属用户外键（级联删除） */
    userId: uuid('user_id').notNull(),
    /** 随机 Session Token 的 SHA-256 hex 摘要（全局唯一） */
    tokenHash: text('token_hash').notNull(),
    /** 会话过期时间戳（默认创建后 30 天） */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** 会话创建时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** 最近一次活跃时间戳 */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('user_sessions_user_id_idx').on(table.userId),
    index('user_sessions_expires_at_idx').on(table.expiresAt),
    unique('user_sessions_token_hash_key').on(table.tokenHash),
    foreignKey({
      name: 'user_sessions_user_id_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete('cascade'),
  ],
);

/** 用户大模型配置表（每用户唯一一份当前生效配置，API Key 经 AES-256-GCM 加密落库） */
export const userModelConfigs = pgTable(
  'user_model_configs',
  {
    /** 所属用户主键兼级联外键（UUID） */
    userId: uuid('user_id').primaryKey(),
    /** 模型提供商标识（openai | anthropic | gemini | deepseek | ollama） */
    provider: text('provider').notNull(),
    /** 具体模型名称 */
    model: text('model').notNull(),
    /** 可选自定义兼容接口地址 */
    baseUrl: text('base_url'),
    /** 经 AES-256-GCM 加密的 API Key 密文（免 Key 提供商允许为空） */
    apiKeyCiphertext: text('api_key_ciphertext'),
    /** API Key 末尾 4 位掩码（供前端脱敏回显） */
    apiKeyLast4: text('api_key_last4'),
    /** 配置最近更新时间 */
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'user_model_configs_user_id_fkey',
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete('cascade'),
  ],
);

/** 知识掌握度图谱概念节点表（存储 ts-fsrs 记忆参数与手动覆盖状态） */
export const conceptNodes = pgTable(
  'concept_nodes',
  {
    /** 概念节点主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 概念节点全局唯一业务短标识（kebab-case） */
    slug: text('slug').notNull(),
    /** 概念展示名称 */
    title: text('title').notNull(),
    /** 所属计算机领域分类 */
    category: text('category').notNull().default('计算机基础'),
    /** 红/黄/绿三色掌握度状态（red | amber | green） */
    mastery: text('mastery').notNull().default('amber'),
    /** 学习者自定义学习备注 */
    notes: text('notes').notNull().default(''),
    /** ts-fsrs 记忆稳定性（单位：天） */
    fsrsStability: real('fsrs_stability').notNull().default(1),
    /** ts-fsrs 概念难度系数（范围 1~10） */
    fsrsDifficulty: real('fsrs_difficulty').notNull().default(5),
    /** ts-fsrs 卡片状态枚举（0=New, 1=Learning, 2=Review, 3=Relearning） */
    fsrsState: integer('fsrs_state').notNull().default(0),
    /** 累计复习次数 */
    fsrsReps: integer('fsrs_reps').notNull().default(0),
    /** 遗忘重学次数 */
    fsrsLapses: integer('fsrs_lapses').notNull().default(0),
    /** 最近一次复习时间戳（首次前为 null） */
    lastReviewAt: timestamp('last_review_at', { withTimezone: true }),
    /** FSRS 计算的下次计划复习时间戳 */
    nextReviewAt: timestamp('next_review_at', { withTimezone: true }),
    /** 是否为免 Key 预置演示种子数据 */
    isDemoSeed: boolean('is_demo_seed').notNull().default(false),
    /** 可选关联最近来源学习会话主键（UUID，用于从记忆图谱直达活教材） */
    sourceSessionId: uuid('source_session_id'),
    /** 可选关联最近来源活教材章节标识（用于回跳后精准定位章节） */
    sourceSectionId: text('source_section_id'),
    /** 节点创建时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** 节点最近更新时间 */
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [unique('concept_nodes_slug_key').on(table.slug)],
);

/** 概念前置依赖有向边表（prerequisite_id -> dependent_id，写前执行 PG WITH RECURSIVE 环检测） */
export const conceptEdges = pgTable(
  'concept_edges',
  {
    /** 依赖边主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 前置基础概念节点外键（级联删除） */
    prerequisiteId: uuid('prerequisite_id').notNull(),
    /** 依赖该前置知识的高阶概念节点外键（级联删除） */
    dependentId: uuid('dependent_id').notNull(),
    /** 依赖边建立时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('concept_edges_pair_unique_idx').on(table.prerequisiteId, table.dependentId),
    foreignKey({
      name: 'concept_edges_prerequisite_id_fkey',
      columns: [table.prerequisiteId],
      foreignColumns: [conceptNodes.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'concept_edges_dependent_id_fkey',
      columns: [table.dependentId],
      foreignColumns: [conceptNodes.id],
    }).onDelete('cascade'),
  ],
);

/** 学习证据事件表（以 JSONB 记录来自对话、交互课件里程碑或手动修正的错因与掌握证据） */
export const learningEvidences = pgTable(
  'learning_evidences',
  {
    /** 证据记录主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 关联概念节点外键（级联删除） */
    conceptId: uuid('concept_id').notNull(),
    /** 证据来源标签（如“Dijkstra 实验 · 里程碑”“手动修正”） */
    source: text('source').notNull(),
    /** 掌握度判定结论（weak | learning | mastered） */
    verdict: text('verdict').notNull(),
    /** 面向学习者展示的错因或掌握摘要 */
    summary: text('summary').notNull(),
    /** 结构化上下文载荷（JSONB，保存回合 ID、课件快照等可审查信息） */
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    /** 证据写入时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'learning_evidences_concept_id_fkey',
      columns: [table.conceptId],
      foreignColumns: [conceptNodes.id],
    }).onDelete('cascade'),
  ],
);

/** 学习会话表（支持多会话新建、切换与激活交互课件） */
export const learningSessions = pgTable(
  'learning_sessions',
  {
    /** 会话主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 所属用户外键（UUID，级联删除，强隔离） */
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 会话展示标题 */
    title: text('title').notNull().default('新学习会话'),
    /** 当前激活展示的交互课件主键（UUID，可为空） */
    activeLabId: uuid('active_lab_id'),
    /** 会话最近一次使用的模型提供商标识 */
    modelProvider: text('model_provider'),
    /** 会话最近一次使用的模型名称 */
    modelName: text('model_name'),
    /** 会话创建时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** 会话最近更新时间 */
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('learning_sessions_user_updated_idx').on(
      table.userId,
      table.updatedAt.desc().nullsFirst(),
    ),
  ],
);

/** 对话回合与消息记录表（持久化用户输入、里程碑触发与私教流式回复状态） */
export const learningTurns = pgTable(
  'learning_turns',
  {
    /** 回合消息主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 所属学习会话外键（级联删除） */
    sessionId: uuid('session_id').notNull(),
    /** 回合发送者角色（user | assistant | milestone） */
    role: text('role').notNull(),
    /** 消息正文内容 */
    content: text('content').notNull().default(''),
    /** 模型思考过程文本 */
    thinking: text('thinking').notNull().default(''),
    /** 回合执行状态（streaming | completed | aborted | error） */
    status: text('status').notNull().default('completed'),
    /** 本回合触发的工具调用摘要数组（JSONB） */
    toolCalls: jsonb('tool_calls').$type<TurnToolCallRecord[]>().notNull().default([]),
    /** 本回合自主联网调研轨迹记录数组（JSONB） */
    researchSteps: jsonb('research_steps').$type<ResearchStepRecord[]>().notNull().default([]),
    /** 本回合产生的活教材或实验变更定位卡数组（JSONB） */
    changeCards: jsonb('change_cards').$type<LessonChangeCard[]>().notNull().default([]),
    /** 本回合发起时附带的活教材划词引用上下文（JSONB，可为空） */
    selectionQuote: jsonb('selection_quote').$type<LessonSelectionQuote | null>(),
    /** 本回合新生成或关联的交互课件主键（UUID，可为空） */
    labId: uuid('lab_id'),
    /** 里程碑主动唤醒类型（可为空） */
    milestoneKind: text('milestone_kind'),
    /** 发起回合时附带的交互课件画布状态快照（JSONB，可为空） */
    snapshot: jsonb('snapshot').$type<BridgeSnapshot | null>(),
    /** 回合创建时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** 回合最近更新时间 */
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('learning_turns_session_created_idx').on(table.sessionId, table.createdAt),
    foreignKey({
      name: 'learning_turns_session_id_fkey',
      columns: [table.sessionId],
      foreignColumns: [learningSessions.id],
    }).onDelete('cascade'),
  ],
);

/** 交互式 HTML/Canvas 课件表（独立于主对话持久化完整源码、画布快照与自修复熔断计数） */
export const interactiveLabs = pgTable(
  'interactive_labs',
  {
    /** 交互课件主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 所属学习会话外键（级联删除） */
    sessionId: uuid('session_id').notNull(),
    /** 生成该课件的私教回合主键（UUID，可为空） */
    turnId: uuid('turn_id'),
    /** 课件展示标题 */
    title: text('title').notNull(),
    /** 锚定在活教材中的所属章节标识 */
    sectionId: text('section_id').notNull().default('lab'),
    /** 课件核心教学目标摘要 */
    objective: text('objective').notNull().default(''),
    /** 原始课件生成需求（供 Self-Healing 自修复子调用携带） */
    prompt: text('prompt').notNull().default(''),
    /** 完整单文件 HTML/Canvas/SVG 课件源码 */
    html: text('html').notNull(),
    /** 最近一次经 TutorBridge syncState 静默同步的画布状态快照（JSONB） */
    snapshot: jsonb('snapshot').$type<BridgeSnapshot | null>(),
    /** 已自动修复次数（用于 2 次熔断保护） */
    repairCount: integer('repair_count').notNull().default(0),
    /** 单次流程最大允许自动修复次数（默认 2） */
    maxRepairs: integer('max_repairs').notNull().default(2),
    /** 当前课件状态（generating | ready | healing | failed） */
    status: text('status').notNull().default('ready'),
    /** 最近一次沙箱运行时报错或修复失败原因 */
    lastError: text('last_error'),
    /** 课件创建时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** 课件最近更新时间 */
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('interactive_labs_session_created_idx').on(
      table.sessionId,
      table.createdAt.desc().nullsFirst(),
    ),
    foreignKey({
      name: 'interactive_labs_session_id_fkey',
      columns: [table.sessionId],
      foreignColumns: [learningSessions.id],
    }).onDelete('cascade'),
  ],
);

/** 活教材主文档表（单会话 1:1 绑定，作为当前会话结构化知识唯一真相源） */
export const lessonDocuments = pgTable(
  'lesson_documents',
  {
    /** 活教材文档主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 所属学习会话外键（唯一约束，级联删除） */
    sessionId: uuid('session_id').notNull(),
    /** 活教材主标题 */
    title: text('title').notNull(),
    /** 副标题或导读摘要 */
    subtitle: text('subtitle'),
    /** 所属学科分类标签 */
    discipline: text('discipline'),
    /** 有序结构化章节数组（JSONB） */
    sections: jsonb('sections').$type<LessonSection[]>().notNull().default([]),
    /** 文末参考来源与行内引用清单（JSONB） */
    citations: jsonb('citations').$type<LessonCitation[]>().notNull().default([]),
    /** 文档生成状态（idle | researching | streaming | ready | error） */
    status: text('status').notNull().default('ready'),
    /** 创建时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    /** 最近更新时间 */
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('lesson_documents_session_id_key').on(table.sessionId),
    foreignKey({
      name: 'lesson_documents_session_id_fkey',
      columns: [table.sessionId],
      foreignColumns: [learningSessions.id],
    }).onDelete('cascade'),
  ],
);

/** 细粒度 LLM Token 与耗时观测账本表（按场景区分主对话、活教材、课件迭代、自修复与记忆蒸馏） */
export const tokenUsageLedger = pgTable(
  'token_usage_ledger',
  {
    /** 账本条目主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 所属用户外键（UUID，级联删除，强隔离） */
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 关联学习会话主键（可为空） */
    sessionId: uuid('session_id'),
    /** 关联回合主键（可为空） */
    turnId: uuid('turn_id'),
    /** 观测场景标签（tutor | lesson_create | lesson_patch | lab_generate | lab_iterate | lab_heal | memory_distill） */
    scene: text('scene').notNull(),
    /** 模型名称标识 */
    model: text('model').notNull().default('unknown'),
    /** 输入 Token 数量 */
    inputTokens: integer('input_tokens').notNull().default(0),
    /** 输出 Token 数量 */
    outputTokens: integer('output_tokens').notNull().default(0),
    /** 本次调用耗时（毫秒） */
    durationMs: integer('duration_ms').notNull().default(0),
    /** 记录写入时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('token_usage_ledger_scene_created_idx').on(
      table.scene,
      table.createdAt.desc().nullsFirst(),
    ),
    index('token_usage_ledger_user_scene_created_idx').on(
      table.userId,
      table.scene,
      table.createdAt.desc().nullsFirst(),
    ),
  ],
);
