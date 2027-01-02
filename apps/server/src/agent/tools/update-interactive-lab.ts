import type { AgentTool } from '@earendil-works/pi-agent-core';
import { str } from '@earendil-works/pi-schema';
import { validateAndExtractLabHtml } from '../lab-html-validator.js';
import { createLabToolErrorResult, isValidLabId } from './lab-tool-result.js';
import { openToolObject, type TutorToolContext, type TutorToolDetails } from './types.js';

const updateInteractiveLabParams = openToolObject({
  labId: str({ description: '目标交互课件 UUID（仅限当前会话内的课件）' }),
  html: str({
    description:
      '修改后的完整单文件 HTML 源码（以 <!DOCTYPE html> 开头、</html> 结尾，内联 style/script，严禁外部资源）；需提交完整新版而非 diff',
  }),
  summary: str({ description: '面向学习者的简短修改摘要' }),
});

/**
 * 创建 `update_interactive_lab` 原生 Pi 工具：校验主 Agent 提交的完整新版 HTML，
 * 通过后原地替换当前会话内目标课件的源码；失败诊断与跨会话拒绝均不写入。
 * @param ctx 私教工具精简领域依赖上下文
 * @returns
 */
export function createUpdateInteractiveLabTool(
  ctx: TutorToolContext,
): AgentTool<typeof updateInteractiveLabParams, TutorToolDetails> {
  return {
    name: 'update_interactive_lab',
    label: '正在原地更新交互式课件...',
    description:
      '用修改后的完整单文件 HTML 原地替换当前会话内指定课件（保留原 ID、标题与章节锚点）。修改前可先用 read_interactive_lab 按 ID 读取当前源码。工具会做与创建相同的静态校验：失败时返回诊断且不改动已保存版本，请修正后在同一轮再次调用本工具；成功后仅返回精简元数据。',
    parameters: updateInteractiveLabParams,
    executionMode: 'sequential',
    replay: 'never',
    async execute(toolCallId, params, signal) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const validation = validateAndExtractLabHtml(params.html);
      if (!validation.ok) {
        return createLabToolErrorResult({
          status: 'invalid_html',
          errors: validation.errors,
          note: '修订版 HTML 未通过静态校验，已保留原课件。请依据 errors 修正后在同一轮重新调用 update_interactive_lab 提交完整 HTML。',
          summary: `课件修订校验未通过：${validation.errors[0] ?? 'HTML 不合格'}`,
        });
      }

      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const updated = isValidLabId(params.labId)
        ? await ctx.labService.updateLabHtml({
            labId: params.labId,
            sessionId: ctx.sessionId,
            html: validation.html,
            summary: params.summary,
            ...(signal ? { signal } : {}),
          })
        : null;
      if (!updated) {
        return createLabToolErrorResult({
          status: 'not_found',
          errors: [`当前会话中不存在课件「${params.labId}」，未修改任何内容。`],
          note: '只能更新当前会话内已保存的课件；请确认目标课件 ID。',
          summary: `未找到当前会话的课件：${params.labId}`,
        });
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              labId: updated.id,
              title: updated.title,
              sectionId: updated.sectionId,
              objective: updated.objective,
              status: updated.status,
              summary: params.summary,
              note: '交互式课件已原地更新并通过校验。请在对话中简短引导学习者体验改动，不要复述 HTML 源码。',
            }),
          },
        ],
        details: {
          summary: `已原地更新交互式课件「${updated.title}」`,
          labUpdated: {
            lab: updated,
            summary: params.summary,
          },
          changeCard: {
            cardId: `card-${toolCallId}-upd-lab`,
            targetType: 'lab',
            sectionId: updated.sectionId,
            labId: updated.id,
            summary: params.summary,
            changeKind: 'updated',
          },
        },
      };
    },
  };
}
