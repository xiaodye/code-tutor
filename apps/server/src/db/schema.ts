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
