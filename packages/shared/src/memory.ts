import { z } from 'zod';

/** 概念节点掌握度三色枚举（red=薄弱/待复习，amber=学习中，green=已掌握） */
export const MasteryStatusSchema = z.enum(['red', 'amber', 'green']);
/** 概念掌握度三色状态类型 */
export type MasteryStatus = z.infer<typeof MasteryStatusSchema>;

/** 掌握度三色状态对应的中文展示文案映射 */
export const MASTERY_LABELS: Record<MasteryStatus, string> = {
  red: '薄弱/待复习',
  amber: '学习中',
  green: '已掌握',
};

/** 单条学习证据的掌握判定枚举 */
export const EvidenceVerdictSchema = z.enum(['weak', 'learning', 'mastered']);
/** 学习证据判定类型 */
export type EvidenceVerdict = z.infer<typeof EvidenceVerdictSchema>;

/** 知识图谱中附着在概念节点下的单条可审查证据链条目 Schema */
export const LearningEvidenceSchema = z.object({
  /** 证据记录主键（UUID） */
  id: z.string().min(1),
  /** 所属概念节点主键（UUID） */
  conceptId: z.string().min(1),
  /** 证据来源描述（如“Dijkstra 实验 · 里程碑”“手动修正”） */
  source: z.string().min(1),
  /** 该条证据对概念掌握度的判定结论 */
  verdict: EvidenceVerdictSchema,
  /** 面向学习者展示的错因或掌握说明 */
  summary: z.string().min(1),
  /** 附加结构化元数据（JSONB，如关联回合 ID、画布快照、活教材章节坐标等） */
  payload: z.record(z.string(), z.unknown()),
  /** 可选关联来源学习会话主键（UUID，用于从记忆图谱回跳活教材） */
  sessionId: z.string().uuid().nullable().optional(),
  /** 可选关联来源活教材章节标识（用于精准定位复习章节） */
  sectionId: z.string().min(1).max(120).nullable().optional(),
  /** 证据记录创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string(),
});
/** 单条学习证据记录 */
export type LearningEvidence = z.infer<typeof LearningEvidenceSchema>;

/** 知识图谱概念节点完整领域模型 Schema（含 ts-fsrs 参数与证据链） */
export const ConceptNodeSchema = z.object({
  /** 概念节点主键（UUID） */
  id: z.string().min(1),
  /** 概念节点业务唯一短标识（kebab-case，用于幂等去重与引用） */
  slug: z.string().min(1),
  /** 面向用户展示的概念名称 */
  title: z.string().min(1),
  /** 所属计算机知识领域分类 */
  category: z.string().min(1),
  /** 当前红/黄/绿掌握状态（可由 FSRS 计算或手动覆盖） */
  mastery: MasteryStatusSchema,
  /** 学习者自定义学习备注（可编辑持久化） */
  notes: z.string(),
  /** ts-fsrs 记忆稳定性（单位：天，非负实数） */
  fsrsStability: z.number().nonnegative(),
  /** ts-fsrs 概念难度系数（范围 1~10） */
  fsrsDifficulty: z.number().min(0).max(10),
  /** ts-fsrs 卡片状态码（0=New, 1=Learning, 2=Review, 3=Relearning） */
  fsrsState: z.number().int().min(0).max(3),
  /** 累计复习次数 */
  fsrsReps: z.number().int().nonnegative(),
  /** 遗忘重学次数 */
  fsrsLapses: z.number().int().nonnegative(),
  /** 基于 ts-fsrs 遗忘曲线实时计算的记忆可提取性百分比（0~100） */
  retrievability: z.number().min(0).max(100),
  /** 最近一次复习或验证时间（ISO-8601 UTC 字符串，未复习时为 null） */
  lastReviewAt: z.string().nullable(),
  /** FSRS 计划下次复习时间（ISO-8601 UTC 字符串，无计划时为 null） */
  nextReviewAt: z.string().nullable(),
  /** 是否属于免 Key 演示预置种子节点 */
  isDemoSeed: z.boolean(),
  /** 可选关联最近来源学习会话主键（UUID，用于一键回跳历史活教材） */
  sourceSessionId: z.string().uuid().nullable().optional(),
  /** 可选关联最近来源活教材章节标识（用于回跳后定位章节） */
  sourceSectionId: z.string().min(1).max(120).nullable().optional(),
  /** 按时间倒序排列的错因与掌握证据链 */
  evidences: z.array(LearningEvidenceSchema),
});
/** 知识图谱概念节点 */
export type ConceptNode = z.infer<typeof ConceptNodeSchema>;

/** 概念前置依赖有向边 Schema（prerequisiteId -> dependentId） */
export const ConceptEdgeSchema = z.object({
  /** 依赖边主键（UUID） */
  id: z.string().min(1),
  /** 前置基础概念节点 ID（有向边起点） */
  prerequisiteId: z.string().min(1),
  /** 依赖该前置知识的高阶概念节点 ID（有向边终点） */
  dependentId: z.string().min(1),
});
/** 概念前置依赖有向边 */
export type ConceptEdge = z.infer<typeof ConceptEdgeSchema>;

/** `GET /api/memory/graph` 知识图谱完整响应契约 Schema */
export const MemoryGraphResponseSchema = z.object({
  /** 知识图谱全部概念节点列表 */
  nodes: z.array(ConceptNodeSchema),
  /** 知识图谱全部前置依赖有向边列表 */
  edges: z.array(ConceptEdgeSchema),
});
/** 知识图谱完整响应体 */
export type MemoryGraphResponse = z.infer<typeof MemoryGraphResponseSchema>;

/** 创建概念节点请求入参 Schema */
export const CreateConceptNodeInputSchema = z.object({
  /** 概念唯一短标识（仅允许小写字母、数字与连字符） */
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
  /** 概念展示名称（1~120 字符） */
  title: z.string().min(1).max(120),
  /** 所属领域分类（默认“计算机基础”） */
  category: z.string().min(1).max(60).default('计算机基础'),
  /** 初始掌握状态（默认 amber 学习中） */
  mastery: MasteryStatusSchema.default('amber'),
  /** 可选初始学习备注 */
  notes: z.string().max(2000).default(''),
  /** 可选关联来源学习会话主键（UUID） */
  sourceSessionId: z.string().uuid().nullable().optional(),
  /** 可选关联来源活教材章节标识 */
  sourceSectionId: z.string().min(1).max(120).nullable().optional(),
});
/** 创建概念节点入参 */
export type CreateConceptNodeInput = z.infer<typeof CreateConceptNodeInputSchema>;

/** 新增概念前置依赖边请求入参 Schema */
export const CreateConceptEdgeInputSchema = z.object({
  /** 前置基础概念节点 UUID */
  prerequisiteId: z.string().uuid(),
  /** 依赖该前置概念的高阶概念节点 UUID */
  dependentId: z.string().uuid(),
});
/** 新增概念前置依赖边入参 */
export type CreateConceptEdgeInput = z.infer<typeof CreateConceptEdgeInputSchema>;

/** 手动修正概念掌握度与学习备注请求入参 Schema */
export const UpdateConceptNodeInputSchema = z.object({
  /** 手动指定的红/黄/绿掌握状态 */
  mastery: MasteryStatusSchema.optional(),
  /** 更新后的学习备注文本（最多 2000 字符） */
  notes: z.string().max(2000).optional(),
  /** 可选附带的手动修正原因说明（写入证据链便于追溯） */
  evidenceNote: z.string().min(1).max(500).optional(),
  /** 可选更新关联来源学习会话主键（UUID） */
  sourceSessionId: z.string().uuid().nullable().optional(),
  /** 可选更新关联来源活教材章节标识 */
  sourceSectionId: z.string().min(1).max(120).nullable().optional(),
});
/** 手动修正概念节点入参 */
export type UpdateConceptNodeInput = z.infer<typeof UpdateConceptNodeInputSchema>;
