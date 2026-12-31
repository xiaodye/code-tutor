import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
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

/** 知识掌握度图谱概念节点表（存储 ts-fsrs 记忆参数与手动覆盖状态） */
export const conceptNodes = pgTable('concept_nodes', {
  /** 概念节点主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
  /** 概念节点全局唯一业务短标识（kebab-case） */
  slug: text('slug').notNull().unique(),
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
});

/** 概念前置依赖有向边表（prerequisite_id -> dependent_id，写前执行 PG WITH RECURSIVE 环检测） */
export const conceptEdges = pgTable(
  'concept_edges',
  {
    /** 依赖边主键（UUID） */
    id: uuid('id').defaultRandom().primaryKey(),
    /** 前置基础概念节点外键（级联删除） */
    prerequisiteId: uuid('prerequisite_id')
      .notNull()
      .references(() => conceptNodes.id, { onDelete: 'cascade' }),
    /** 依赖该前置知识的高阶概念节点外键（级联删除） */
    dependentId: uuid('dependent_id')
      .notNull()
      .references(() => conceptNodes.id, { onDelete: 'cascade' }),
    /** 依赖边建立时间 */
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('concept_edges_pair_unique_idx').on(table.prerequisiteId, table.dependentId),
  ],
);

/** 学习证据事件表（以 JSONB 记录来自对话、交互课件里程碑或手动修正的错因与掌握证据） */
export const learningEvidences = pgTable('learning_evidences', {
  /** 证据记录主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
  /** 关联概念节点外键（级联删除） */
  conceptId: uuid('concept_id')
    .notNull()
    .references(() => conceptNodes.id, { onDelete: 'cascade' }),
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
});

/** 学习会话表（支持多会话新建、切换与激活交互课件） */
export const learningSessions = pgTable('learning_sessions', {
  /** 会话主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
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
});

/** 对话回合与消息记录表（持久化用户输入、里程碑触发与私教流式回复状态） */
export const learningTurns = pgTable('learning_turns', {
  /** 回合消息主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
  /** 所属学习会话外键（级联删除） */
  sessionId: uuid('session_id')
    .notNull()
    .references(() => learningSessions.id, { onDelete: 'cascade' }),
  /** 回合发送者角色（user | assistant | milestone） */
  role: text('role').notNull(),
  /** 消息正文内容 */
  content: text('content').notNull().default(''),
  /** 模型思考过程文本 */
  thinking: text('thinking').notNull().default(''),
  /** 回合执行状态（streaming | completed | aborted | error） */
  status: text('status').notNull().default('completed'),
  /** 本回合触发的工具调用摘要数组（JSONB） */
  toolCalls: jsonb('tool_calls')
    .$type<
      Array<{
        toolCallId: string;
        toolName: string;
        summary: string;
        isError: boolean;
      }>
    >()
    .notNull()
    .default([]),
  /** 本回合自主联网调研轨迹记录数组（JSONB） */
  researchSteps: jsonb('research_steps')
    .$type<
      Array<{
        stepId: string;
        kind: 'search' | 'fetch';
        queryOrUrl: string;
        title?: string;
        domain?: string;
        status: 'running' | 'done' | 'skipped';
        resultCount?: number;
        note?: string;
      }>
    >()
    .notNull()
    .default([]),
  /** 本回合产生的活教材或实验变更定位卡数组（JSONB） */
  changeCards: jsonb('change_cards')
    .$type<
      Array<{
        cardId: string;
        targetType: 'lesson' | 'lab';
        sectionId?: string;
        sectionTitle?: string;
        labId?: string;
        version?: number;
        summary: string;
        changeKind: 'created' | 'updated' | 'appended' | 'inserted' | 'removed' | 'undone';
      }>
    >()
    .notNull()
    .default([]),
  /** 本回合发起时附带的活教材划词引用上下文（JSONB，可为空） */
  selectionQuote: jsonb('selection_quote').$type<{
    sectionId: string;
    sectionTitle: string;
    excerpt: string;
    intent: 'ask' | 'example';
  } | null>(),
  /** 本回合新生成或关联的交互课件主键（UUID，可为空） */
  labId: uuid('lab_id'),
  /** 里程碑主动唤醒类型（可为空） */
  milestoneKind: text('milestone_kind'),
  /** 发起回合时附带的交互课件画布状态快照（JSONB，可为空） */
  snapshot: jsonb('snapshot').$type<Record<string, unknown> | null>(),
  /** 回合创建时间 */
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  /** 回合最近更新时间 */
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** 交互式 HTML/Canvas 课件表（独立于主对话持久化完整源码、画布快照与自修复熔断计数） */
export const interactiveLabs = pgTable('interactive_labs', {
  /** 交互课件主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
  /** 所属学习会话外键（级联删除） */
  sessionId: uuid('session_id')
    .notNull()
    .references(() => learningSessions.id, { onDelete: 'cascade' }),
  /** 生成该课件的私教回合主键（UUID，可为空） */
  turnId: uuid('turn_id'),
  /** 课件展示标题 */
  title: text('title').notNull(),
  /** 锚定在活教材中的所属章节标识 */
  sectionId: text('section_id').notNull().default('lab'),
  /** 课件当前版本号（从 1 起递增） */
  version: integer('version').notNull().default(1),
  /** 课件核心教学目标摘要 */
  objective: text('objective').notNull().default(''),
  /** 原始课件生成需求（供 Self-Healing 自修复子调用携带） */
  prompt: text('prompt').notNull().default(''),
  /** 完整单文件 HTML/Canvas/SVG 课件源码 */
  html: text('html').notNull(),
  /** 最近一次经 TutorBridge syncState 静默同步的画布状态快照（JSONB） */
  snapshot: jsonb('snapshot').$type<Record<string, unknown> | null>(),
  /** 已自动修复次数（用于 2 次熔断保护） */
  repairCount: integer('repair_count').notNull().default(0),
  /** 单次流程最大允许自动修复次数（默认 2） */
  maxRepairs: integer('max_repairs').notNull().default(2),
  /** 当前课件状态（ready | healing | failed） */
  status: text('status').notNull().default('ready'),
  /** 最近一次沙箱运行时报错或修复失败原因 */
  lastError: text('last_error'),
  /** 课件创建时间 */
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  /** 课件最近更新时间 */
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** 交互课件历史版本快照表（记录每次生成与原地增量迭代后的 HTML，支持一键回退与切换版本） */
export const interactiveLabVersions = pgTable('interactive_lab_versions', {
  /** 版本快照主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
  /** 所属交互课件外键（级联删除） */
  labId: uuid('lab_id')
    .notNull()
    .references(() => interactiveLabs.id, { onDelete: 'cascade' }),
  /** 所属学习会话外键（级联删除） */
  sessionId: uuid('session_id')
    .notNull()
    .references(() => learningSessions.id, { onDelete: 'cascade' }),
  /** 触发该版本的助手回合主键（可为空） */
  turnId: uuid('turn_id'),
  /** 版本编号（从 1 起递增） */
  version: integer('version').notNull(),
  /** 该版本完整单文件 HTML 源码 */
  html: text('html').notNull(),
  /** 本次变更或迭代说明 */
  summary: text('summary').notNull().default(''),
  /** 快照创建时间 */
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** 活教材主文档表（单会话 1:1 绑定，作为当前会话结构化知识唯一真相源） */
export const lessonDocuments = pgTable('lesson_documents', {
  /** 活教材文档主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
  /** 所属学习会话外键（唯一约束，级联删除） */
  sessionId: uuid('session_id')
    .notNull()
    .unique()
    .references(() => learningSessions.id, { onDelete: 'cascade' }),
  /** 活教材主标题 */
  title: text('title').notNull(),
  /** 副标题或导读摘要 */
  subtitle: text('subtitle'),
  /** 所属学科分类标签 */
  discipline: text('discipline'),
  /** 有序结构化章节数组（JSONB） */
  sections: jsonb('sections')
    .$type<
      Array<{
        sectionId: string;
        title: string;
        level: 1 | 2 | 3;
        markdown: string;
      }>
    >()
    .notNull()
    .default([]),
  /** 文末参考来源与行内引用清单（JSONB） */
  citations: jsonb('citations')
    .$type<
      Array<{
        index: number;
        title: string;
        url: string;
        domain: string;
        snippet?: string;
      }>
    >()
    .notNull()
    .default([]),
  /** 当前活教材修订版本号（从 1 起递增） */
  version: integer('version').notNull().default(1),
  /** 文档生成状态（idle | researching | streaming | ready | error） */
  status: text('status').notNull().default('ready'),
  /** 创建时间 */
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  /** 最近更新时间 */
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** 活教材修订快照表（用于一键撤销、历史版本回溯与变更定位） */
export const lessonRevisions = pgTable('lesson_revisions', {
  /** 修订快照主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
  /** 所属活教材文档外键（级联删除） */
  lessonId: uuid('lesson_id')
    .notNull()
    .references(() => lessonDocuments.id, { onDelete: 'cascade' }),
  /** 所属学习会话外键（级联删除） */
  sessionId: uuid('session_id')
    .notNull()
    .references(() => learningSessions.id, { onDelete: 'cascade' }),
  /** 触发本次修订的助手回合主键（可为空） */
  turnId: uuid('turn_id'),
  /** 对应修订版本号 */
  version: integer('version').notNull(),
  /** 快照时的文档主标题 */
  title: text('title').notNull(),
  /** 快照时的副标题 */
  subtitle: text('subtitle'),
  /** 快照时的学科标签 */
  discipline: text('discipline'),
  /** 快照时的有序章节列表（JSONB） */
  sections: jsonb('sections')
    .$type<
      Array<{
        sectionId: string;
        title: string;
        level: 1 | 2 | 3;
        markdown: string;
      }>
    >()
    .notNull()
    .default([]),
  /** 快照时的参考来源列表（JSONB） */
  citations: jsonb('citations')
    .$type<
      Array<{
        index: number;
        title: string;
        url: string;
        domain: string;
        snippet?: string;
      }>
    >()
    .notNull()
    .default([]),
  /** 变更摘要说明 */
  summary: text('summary').notNull().default(''),
  /** 本次修订受影响的章节 sectionId 列表（JSONB） */
  affectedSectionIds: jsonb('affected_section_ids').$type<string[]>().notNull().default([]),
  /** 变更动作类型（created | updated | appended | inserted | removed | undone） */
  changeKind: text('change_kind').notNull().default('created'),
  /** 快照创建时间 */
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** 细粒度 LLM Token 与耗时观测账本表（按场景区分主对话、活教材、课件迭代、自修复与记忆蒸馏） */
export const tokenUsageLedger = pgTable('token_usage_ledger', {
  /** 账本条目主键（UUID） */
  id: uuid('id').defaultRandom().primaryKey(),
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
});
