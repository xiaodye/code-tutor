import type { AgentTool } from '@earendil-works/pi-agent-core';
import { arr, oneOf, opt, str } from '@earendil-works/pi-schema';
import type { LessonRepository } from '../../repositories/lesson.repository.js';
import {
  lessonCitationSchema,
  openToolObject,
  type TutorToolContext,
  type TutorToolDetails,
} from './types.js';

const patchLivingTextbookParams = openToolObject({
  operation: oneOf(['update_section', 'insert_section', 'append_to_section', 'remove_section']),
  sectionId: str({ description: '目标章节稳定 sectionId' }),
  afterSectionId: opt(str({ description: 'insert_section 时指定插入在哪个章节之后' })),
  title: opt(str({ description: '修订或新建章节标题' })),
  level: opt(oneOf([1, 2, 3])),
  markdown: opt(str({ description: '修订后完整章节正文，或 append_to_section 追加片段' })),
  citations: opt(arr(lessonCitationSchema)),
  summary: str({ description: '面向学习者的简短局部修改摘要' }),
});

/**
 * 创建 `patch_living_textbook` 原生 Pi 工具：按 `sectionId` 原地局部修订现有活教材并合并引用，
 * 通过 `details` 上报文档更新与变更定位卡。
 * @param ctx 私教工具精简领域依赖上下文
 * @param lessonRepo 活教材主文档仓储
 * @returns
 */
export function createPatchLivingTextbookTool(
  ctx: TutorToolContext,
  lessonRepo: LessonRepository,
): AgentTool<typeof patchLivingTextbookParams, TutorToolDetails> {
  return {
    name: 'patch_living_textbook',
    label: '正在局部修订活教材...',
    description:
      '按章节 sectionId 精准局部编辑现有活教材（严禁无故覆写未涉及章节），原地更新并增量合并引用。',
    parameters: patchLivingTextbookParams,
    executionMode: 'sequential',
    replay: 'never',
    async execute(toolCallId, params) {
      const patched = await lessonRepo.patchLesson({
        sessionId: ctx.sessionId,
        operation: params.operation,
        sectionId: params.sectionId,
        afterSectionId: params.afterSectionId,
        title: params.title,
        level: params.level,
        markdown: params.markdown,
        citations: params.citations?.map((c) => ({
          index: Math.max(1, Math.round(c.index)),
          title: c.title,
          url: c.url,
          domain: c.domain,
          ...(c.snippet ? { snippet: c.snippet } : {}),
        })),
      });

      const targetSection = patched.lesson.sections.find((s) => s.sectionId === params.sectionId);

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              lessonId: patched.lesson.id,
              operation: params.operation,
              affectedSectionIds: patched.affectedSectionIds,
              note: '已在右侧活教材完成原地局部修订。请在左侧对话仅输出 2~3 句口语化解释，勿复述整段正文！',
            }),
          },
        ],
        details: {
          summary: `已局部修订活教材《${patched.lesson.title}》`,
          lessonUpdate: {
            lesson: patched.lesson,
            affectedSectionIds: patched.affectedSectionIds,
            changeKind: patched.changeKind,
            summary: params.summary,
          },
          changeCard: {
            cardId: `card-${toolCallId}-patch`,
            targetType: 'lesson',
            sectionId: targetSection?.sectionId ?? patched.affectedSectionIds[0],
            sectionTitle: targetSection?.title,
            summary: params.summary,
            changeKind: patched.changeKind,
          },
        },
      };
    },
  };
}
