import type { AgentTool } from '@earendil-works/pi-agent-core';
import { opt, str } from '@earendil-works/pi-schema';
import { openToolObject, type TutorToolContext, type TutorToolDetails } from './types.js';

const updateInteractiveLabParams = openToolObject({
  labId: opt(str({ description: '目标交互课件 UUID（省略时默认当前活跃实验）' })),
  instruction: str({
    description:
      '对现有实验的具体增量改动要求（如新增滑块、对比模式、测验，或 2D 与 3D 视角之间的原地升级）',
  }),
  summary: str({ description: '面向学习者的简短修改摘要' }),
});

/**
 * 创建 `update_interactive_lab` 原生 Pi 工具：基于现有课件与增量修改指令原地迭代 HTML，
 * 仅向主对话回传精简元数据，通过 `details` 上报更新后的课件与变更定位卡。
 * @param ctx 私教工具精简领域依赖上下文
 * @returns
 */
export function createUpdateInteractiveLabTool(
  ctx: TutorToolContext,
): AgentTool<typeof updateInteractiveLabParams, TutorToolDetails> {
  return {
    name: 'update_interactive_lab',
    label: '正在原地增量迭代交互式课件...',
    description:
      '通过独立模型子调用基于当前交互式课件 HTML 与改动指令原地更新并热替换沙箱，严禁将 HTML 写入主对话。',
    parameters: updateInteractiveLabParams,
    executionMode: 'sequential',
    replay: 'never',
    async execute(toolCallId, params, signal) {
      const targetLabId = params.labId ?? ctx.getActiveLabId();
      if (!targetLabId) {
        throw new Error('当前会话尚无可迭代的交互式课件，请先调用 create_interactive_lab 创建。');
      }

      const updated = await ctx.labService.iterateLab({
        sessionId: ctx.sessionId,
        labId: targetLabId,
        instruction: params.instruction,
        modelConfig: ctx.modelConfig,
        signal,
      });

      // 严禁把完整 HTML 回传主对话上下文，仅返回精简元数据
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              labId: updated.id,
              title: updated.title,
              sectionId: updated.sectionId,
              summary: params.summary,
              note: '交互式课件已原地更新并热替换。请在对话中仅用 2 句引导体验改动。',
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
