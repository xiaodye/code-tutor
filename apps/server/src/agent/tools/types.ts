import type {
  InteractiveLab,
  LessonChangeCard,
  LessonChangeKind,
  LessonCitation,
  LessonDocument,
  ModelConfig,
  ResearchStepRecord,
} from '@warm-tutor/shared';
import { num, obj, opt, str, type Properties } from '@earendil-works/pi-schema';
import type { LessonRepository } from '../../repositories/lesson.repository.js';
import type { LabService } from '../../services/lab.service.js';
import type { ResearchService } from '../../services/research.service.js';
import type { FinalLessonStreamPayload } from '../lesson-stream-tracker.js';

/** 私教工具执行所需的精简领域依赖上下文（不含任何 SSE 总线或可变状态累加器） */
export interface TutorToolContext {
  /** 目标学习会话主键（UUID） */
  sessionId: string;
  /** 当前助手回合主键（UUID） */
  turnId: string;
  /** 后端解密后的用户模型配置 */
  modelConfig: ModelConfig;
  /** 读取当前会话最新活跃交互课件 UUID 的只读访问器 */
  getActiveLabId: () => string | null;
  /** 交互课件持久化与独立子管线服务 */
  labService: LabService;
  /** 随回合取消后台课件生成 */
  turnSignal?: AbortSignal;
  /** 可选活教材主文档仓储 */
  lessonRepo?: LessonRepository;
  /** 可选自主联网调研服务 */
  researchService?: ResearchService;
}

/** 已启动的后台课件任务与事件元数据 */
export interface TutorBackgroundLabSpec extends Awaited<
  ReturnType<LabService['startBackgroundLab']>
> {
  /** 生成就绪后构建变更定位卡 ID 时使用的后缀标识 */
  cardIdSuffix: string;
  /** 后台课件生成就绪后展示在变更定位卡中的摘要文案 */
  readySummary: string;
}

/** 活教材创建或局部修订完成后回传给主 Agent 的结构化变更载荷 */
export interface TutorToolLessonUpdate {
  /** 持久化后的最新完整活教材文档 */
  lesson: LessonDocument;
  /** 本次变更涉及的章节 sectionId 列表 */
  affectedSectionIds: string[];
  /** 活教材变更动作类型 */
  changeKind: LessonChangeKind;
  /** 面向学习者的变更说明 */
  summary: string;
}

/** 交互课件原地增量更新后回传给主 Agent 的结构化变更载荷 */
export interface TutorToolLabUpdate {
  /** 更新后的完整交互课件实体 */
  lab: InteractiveLab;
  /** 面向学习者的本次修改摘要 */
  summary: string;
}

/**
 * 私教工具通过 Pi 原生 `onUpdate` 与终态返回值 `details` 向主 Agent 回传的统一结构化载荷，
 * 彻底解耦工具逻辑与 SSE 传输层，并内聚工具展示摘要。
 */
export interface TutorToolDetails {
  /** 面向前端工具轨迹展示的一行精简中文摘要（终态结果提供） */
  summary?: string;
  /** 同步生成的交互课件实体（触发 `lab_generated` 事件） */
  lab?: InteractiveLab;
  /** 原地增量更新后的交互课件与摘要（触发 `lab_updated` 事件） */
  labUpdated?: TutorToolLabUpdate;
  /** 需由主 Agent 拉起后台异步填充的占位交互课件规格（触发 `lab_placeholder_created` 及后续热加载） */
  backgroundLab?: TutorBackgroundLabSpec;
  /** 活教材完整入参载荷（供主 Agent 经 `lessonStreamTracker.flushFinal` 补发剩余流式尾部） */
  lessonStreamFinal?: FinalLessonStreamPayload;
  /** 活教材持久化变更结果（触发 `lesson_updated` 事件） */
  lessonUpdate?: TutorToolLessonUpdate;
  /** 对话流内渲染的可点击变更定位卡（触发 `lesson_change_card` 事件） */
  changeCard?: LessonChangeCard;
  /** 联网调研步骤记录（`onUpdate` 上报 `running`，终态上报 `done` / `skipped`） */
  researchStep?: ResearchStepRecord;
}

/**
 * 创建允许额外字段的工具参数对象 schema，保持宽松兼容模型偶发的附加字段。
 * @param properties 对象字段定义
 * @returns 允许额外字段的工具参数 schema
 */
export function openToolObject<const P extends Properties>(properties: P) {
  return obj(properties, { open: true });
}

/** 活教材创建与局部修订共用的参考来源引用条目 schema */
export const lessonCitationSchema = openToolObject({
  /** 正文角标编号（从 1 开始递增） */
  index: num({ minimum: 1 }),
  /** 参考来源标题 */
  title: str(),
  /** 参考来源完整 URL */
  url: str(),
  /** 参考来源规范化域名 */
  domain: str(),
  /** 可选来源摘要片段 */
  snippet: opt(str()),
});

/** 工具参数传入的原始引用条目形状 */
export interface RawLessonCitationInput {
  /** 正文角标编号（可能为小数或小于 1，将在规范化阶段修正为正整数） */
  index: number;
  /** 参考来源标题 */
  title: string;
  /** 参考来源完整 URL */
  url: string;
  /** 参考来源规范化域名 */
  domain: string;
  /** 可选来源摘要片段 */
  snippet?: string;
}

/**
 * 将工具入参中的参考来源引用列表规范化为可持久化的 `LessonCitation[]`，
 * 统一将角标编号修正为不小于 1 的整数并剥离空 `snippet`。
 * @param citations 原始参考来源引用条目列表
 * @returns
 */
export function normalizeLessonCitations(citations: RawLessonCitationInput[]): LessonCitation[] {
  return citations.map((cit) => ({
    index: Math.max(1, Math.round(cit.index)),
    title: cit.title,
    url: cit.url,
    domain: cit.domain,
    ...(cit.snippet ? { snippet: cit.snippet } : {}),
  }));
}
