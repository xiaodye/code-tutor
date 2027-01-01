import type { LessonCitation, LessonSection } from '@warm-tutor/shared';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { arr, oneOf, opt, str } from '@earendil-works/pi-schema';
import type { LessonRepository } from '../../repositories/lesson.repository.js';
import {
  lessonCitationSchema,
  openToolObject,
  type TutorToolContext,
  type TutorToolDetails,
} from './types.js';

const createLivingTextbookParams = openToolObject({
  title: str({ description: '活教材主标题' }),
  subtitle: opt(str({ description: '导读副标题' })),
  discipline: opt(str({ description: '学科分类，如“物理学”“金融学”“分布式系统”' })),
  sections: arr(
    openToolObject({
      sectionId: str({ description: '稳定唯一的章节 ID（kebab-case）' }),
      title: str({ description: '章节标题' }),
      level: opt(oneOf([1, 2, 3])),
      markdown: str({
        description: '章节 Markdown 正文（可含公式、代码块、Mermaid 与 [n] 角标）',
      }),
    }),
    { minItems: 1 },
  ),
  citations: opt(arr(lessonCitationSchema)),
  lab: opt(
    openToolObject({
      sectionId: str({ description: '锚定实验的目标章节 sectionId' }),
      title: str({ description: '交互实验标题' }),
      objective: str({ description: '实验教学目标摘要' }),
      prompt: str({ description: '独立子调用生成 HTML 交互实验的详细要求' }),
    }),
  ),
});

/**
 * 创建 `create_living_textbook` 原生 Pi 工具：持久化初版多章节活教材并可选写入占位课件，
 * 通过 `details` 将流式补尾载荷、文档更新、变更卡与可选后台课件规格回传主对话 Agent 收口。
 * @param ctx 私教工具精简领域依赖上下文
 * @param lessonRepo 活教材主文档仓储
 * @returns
 */
export function createCreateLivingTextbookTool(
  ctx: TutorToolContext,
  lessonRepo: LessonRepository,
): AgentTool<typeof createLivingTextbookParams, TutorToolDetails> {
  return {
    name: 'create_living_textbook',
    label: '正在编写活教材...',
    description:
      '首轮一次性在右侧舞台流式写入完整多章节活教材，并可选声明 1 个核心交互实验占位（后台异步独立生成）。严禁将大段教材正文复述到左侧对话中。',
    parameters: createLivingTextbookParams,
    executionMode: 'sequential',
    replay: 'never',
    async execute(toolCallId, params, signal) {
      const normalizedSections: LessonSection[] = params.sections.map((sec) => ({
        sectionId: sec.sectionId,
        title: sec.title,
        level: sec.level ?? 2,
        markdown: sec.markdown,
      }));
      const normalizedCitations: LessonCitation[] = (params.citations ?? []).map((cit) => ({
        index: Math.max(1, Math.round(cit.index)),
        title: cit.title,
        url: cit.url,
        domain: cit.domain,
        ...(cit.snippet ? { snippet: cit.snippet } : {}),
      }));

      // 持久化活教材主文档（即便后续课件被中止也完整保留已生成教材）
      const affectedSectionIds = normalizedSections.map((s) => s.sectionId);
      const lessonSummary = `已生成初版活教材《${params.title}》（${normalizedSections.length} 个章节）`;
      const savedLesson = await lessonRepo.saveLesson({
        sessionId: ctx.sessionId,
        title: params.title,
        subtitle: params.subtitle ?? null,
        discipline: params.discipline ?? null,
        sections: normalizedSections,
        citations: normalizedCitations,
        status: 'ready',
      });

      // 若声明了核心交互式课件，先写入 generating 占位记录，由主 Agent 拉起后台异步子调用
      const placeholder =
        params.lab && !signal?.aborted
          ? await ctx.labService.createLabPlaceholder({
              sessionId: ctx.sessionId,
              turnId: ctx.turnId,
              sectionId: params.lab.sectionId,
              title: params.lab.title,
              objective: params.lab.objective,
              prompt: params.lab.prompt,
            })
          : null;

      // 严格分流提醒：只回传精简元信息，严禁把整篇正文或 HTML 塞回对话
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              lessonId: savedLesson.id,
              sectionCount: normalizedSections.length,
              labId: placeholder?.id ?? null,
              note: '已在右侧活教材完成初版写入（交互式课件已在后台异步构建）。请在左侧对话正文仅输出 2~4 句口语化直觉点拨与启发问题，严禁复述教材大段正文！',
            }),
          },
        ],
        details: {
          summary: `已生成活教材《${savedLesson.title}》（${savedLesson.sections.length} 章）`,
          lessonStreamFinal: {
            title: params.title,
            subtitle: params.subtitle,
            discipline: params.discipline,
            sections: normalizedSections,
          },
          lessonUpdate: {
            lesson: savedLesson,
            affectedSectionIds,
            changeKind: 'created',
            summary: lessonSummary,
          },
          changeCard: {
            cardId: `card-${toolCallId}-lesson`,
            targetType: 'lesson',
            sectionId: normalizedSections[0]?.sectionId,
            sectionTitle: normalizedSections[0]?.title,
            summary: lessonSummary,
            changeKind: 'created',
          },
          ...(placeholder
            ? {
                backgroundLab: {
                  placeholder,
                  cardIdSuffix: 'lab',
                  readySummary: `交互式课件「${placeholder.title}」已构建就绪`,
                },
              }
            : {}),
        },
      };
    },
  };
}
