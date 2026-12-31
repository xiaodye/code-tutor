import { z } from 'zod';

/** 活教材文档生成状态枚举 */
export const LessonStatusSchema = z.enum(['idle', 'researching', 'streaming', 'ready', 'error']);
/** 活教材文档生成状态类型 */
export type LessonStatus = z.infer<typeof LessonStatusSchema>;

/** 活教材文末参考来源与行内角标引用条目 Schema */
export const LessonCitationSchema = z.object({
  /** 行内角标编号（从 1 开始递增，对应正文中 [1]、[2]） */
  index: z.number().int().positive(),
  /** 参考来源页面或文献标题 */
  title: z.string().min(1),
  /** 原始参考链接 URL */
  url: z.string().url(),
  /** 来源网站域名（用于轻量展示） */
  domain: z.string().min(1),
  /** 可选抓取摘要片段 */
  snippet: z.string().optional(),
});
/** 活教材参考来源条目 */
export type LessonCitation = z.infer<typeof LessonCitationSchema>;

/** 活教材中的单个结构化章节 Schema（以稳定 sectionId 作为局部 Patch 与实验锚点坐标） */
export const LessonSectionSchema = z.object({
  /** 章节稳定唯一标识（kebab-case，用于局部编辑、划词定位与实验锚定） */
  sectionId: z.string().min(1).max(120),
  /** 章节标题文本 */
  title: z.string().min(1).max(200),
  /** 标题层级（1~3 级） */
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
  /** 章节 Markdown 正文内容（支持 GFM、代码块、KaTeX、Mermaid 与 [n] 引用角标） */
  markdown: z.string(),
});
/** 活教材结构化章节 */
export type LessonSection = z.infer<typeof LessonSectionSchema>;

/** 活教材完整文档领域模型 Schema */
export const LessonDocumentSchema = z.object({
  /** 活教材文档主键 */
  id: z.string().min(1),
  /** 所属学习会话标识（实时会话为 UUID，内置示例为 demo ID） */
  sessionId: z.string().min(1),
  /** 活教材主标题 */
  title: z.string().min(1),
  /** 可选副标题或导读摘要 */
  subtitle: z.string().optional(),
  /** 可选学科分类标签（如“图论与算法”“分布式系统”“宏观经济学”） */
  discipline: z.string().optional(),
  /** 按阅读顺序排列的结构化章节列表 */
  sections: z.array(LessonSectionSchema),
  /** 文末汇总的可点击参考来源清单 */
  citations: z.array(LessonCitationSchema),
  /** 当前活教材修订版本号（从 1 起递增，0 表示空文档） */
  version: z.number().int().nonnegative(),
  /** 当前生成与流式渲染状态 */
  status: LessonStatusSchema,
  /** 最近更新时间（ISO-8601 UTC 字符串） */
  updatedAt: z.string(),
});
/** 活教材完整文档 */
export type LessonDocument = z.infer<typeof LessonDocumentSchema>;

/** 文内交互式课件入口卡所需的锚定课件元数据 */
export interface LessonAnchoredLab {
  /** 交互式课件唯一标识 */
  id: string;
  /** 锚定所属的活教材章节标识 */
  sectionId: string;
  /** 交互式课件展示标题 */
  title: string;
  /** 交互式课件教学目标摘要 */
  objective: string;
  /** 交互式课件当前构建或运行状态 */
  status: 'generating' | 'ready' | 'healing' | 'failed';
  /** 交互式课件当前版本号（从 1 起递增） */
  version?: number;
  /** 交互式课件单文件 HTML 源码（仅进入交互式课件视图时传入沙箱） */
  html: string;
}

/** 活教材或交互课件变更类型枚举 */
export const LessonChangeKindSchema = z.enum([
  'created',
  'updated',
  'appended',
  'inserted',
  'removed',
  'undone',
]);
/** 活教材或交互课件变更类型 */
export type LessonChangeKind = z.infer<typeof LessonChangeKindSchema>;

/** 左侧对话流渲染的可点击「变更定位卡」Schema */
export const LessonChangeCardSchema = z.object({
  /** 变更卡片唯一标识 */
  cardId: z.string().min(1),
  /** 变更目标类型（活教材章节或交互实验） */
  targetType: z.enum(['lesson', 'lab']),
  /** 目标章节标识（活教材变更或实验所属章节） */
  sectionId: z.string().min(1).optional(),
  /** 目标章节标题（可选展示） */
  sectionTitle: z.string().optional(),
  /** 目标交互课件 UUID（实验变更时携带） */
  labId: z.string().uuid().optional(),
  /** 变更后的文档或课件版本号 */
  version: z.number().int().nonnegative().optional(),
  /** 面向学习者的简短变更摘要 */
  summary: z.string().min(1),
  /** 变更动作类型 */
  changeKind: LessonChangeKindSchema,
});
/** 活教材或交互课件变更定位卡 */
export type LessonChangeCard = z.infer<typeof LessonChangeCardSchema>;

/** 活教材修订历史摘要条目 Schema（供撤销与版本回溯展示） */
export const LessonRevisionSummarySchema = z.object({
  /** 修订快照主键（UUID） */
  id: z.string().uuid(),
  /** 对应的活教材版本号 */
  version: z.number().int().positive(),
  /** 变更说明摘要 */
  summary: z.string(),
  /** 本次修订受影响的章节 sectionId 列表 */
  affectedSectionIds: z.array(z.string()),
  /** 变更类型 */
  changeKind: LessonChangeKindSchema,
  /** 触发该修订的助手回合 UUID（可为空） */
  turnId: z.string().uuid().nullable(),
  /** 快照创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string(),
});
/** 活教材修订历史摘要 */
export type LessonRevisionSummary = z.infer<typeof LessonRevisionSummarySchema>;

/** 首轮生成活教材时声明的流式增量事件负载 Schema */
export const LessonStreamDeltaSchema = z.object({
  /** 可选文档标题 */
  title: z.string().optional(),
  /** 可选学科分类 */
  discipline: z.string().optional(),
  /** 可选副标题 */
  subtitle: z.string().optional(),
  /** 当前流式写入的章节序号（从 0 起） */
  sectionIndex: z.number().int().nonnegative().optional(),
  /** 当前流式写入的章节 ID */
  sectionId: z.string().min(1).optional(),
  /** 当前流式写入的章节标题 */
  sectionTitle: z.string().optional(),
  /** 当前流式写入的章节 Markdown 正文片段 */
  markdownDelta: z.string().optional(),
  /** 当前活教材生成状态 */
  status: LessonStatusSchema.optional(),
});
/** 活教材流式增量负载 */
export type LessonStreamDelta = z.infer<typeof LessonStreamDeltaSchema>;

/** 划词或选段落追问附带的活教材引用上下文 Schema */
export const LessonSelectionQuoteSchema = z.object({
  /** 引用所属章节 sectionId */
  sectionId: z.string().min(1).max(120),
  /** 引用所属章节标题 */
  sectionTitle: z.string().min(1).max(200),
  /** 选中的原文片段（最多 1500 字符） */
  excerpt: z.string().min(1).max(1500),
  /** 快捷意图（ask=问私教，example=补充举例） */
  intent: z.enum(['ask', 'example']).default('ask'),
});
/** 划词引用上下文 */
export type LessonSelectionQuote = z.infer<typeof LessonSelectionQuoteSchema>;

/** 活教材撤销或恢复指定历史修订版本入参 Schema */
export const RestoreLessonRevisionInputSchema = z.object({
  /** 可选目标历史版本号；省略时默认一键回退至上一版本 */
  version: z.number().int().positive().optional(),
});
/** 恢复活教材历史版本入参 */
export type RestoreLessonRevisionInput = z.infer<typeof RestoreLessonRevisionInputSchema>;

/** 活教材撤销/恢复响应 Schema */
export const RestoreLessonRevisionResponseSchema = z.object({
  /** 恢复后的最新活教材文档 */
  lesson: LessonDocumentSchema,
  /** 新写入的撤销修订摘要 */
  revision: LessonRevisionSummarySchema,
  /** 全部修订历史摘要列表（按版本号倒序） */
  revisions: z.array(LessonRevisionSummarySchema),
  /** 受影响的章节 sectionId 列表 */
  affectedSectionIds: z.array(z.string()),
});
/** 活教材撤销/恢复响应 */
export type RestoreLessonRevisionResponse = z.infer<typeof RestoreLessonRevisionResponseSchema>;
