import type { AgentTool } from '@earendil-works/pi-agent-core';
import { str } from '@earendil-works/pi-schema';
import { openToolObject, type TutorToolContext, type TutorToolDetails } from './types.js';

const readInteractiveLabParams = openToolObject({
  labId: str({ description: '目标交互课件 UUID' }),
});

/**
 * 创建 `read_interactive_lab` 原生 Pi 只读工具：按 ID 读取当前会话已保存课件的完整 HTML 与元数据，
 * 课件不存在或属于其他会话时返回错误且不泄露内容。
 * @param ctx 私教工具精简领域依赖上下文
 * @returns
 */
export function createReadInteractiveLabTool(
  ctx: TutorToolContext,
): AgentTool<typeof readInteractiveLabParams, TutorToolDetails> {
  return {
    name: 'read_interactive_lab',
    label: '正在读取交互式课件源码...',
    description:
      '按课件 ID 读取当前会话已保存的完整单文件 HTML 与元数据（标题、目标、需求、章节锚点、状态）。修改已有课件前先用本工具取得当前源码；读取结果仅用于本轮工具交互，不会进入后续普通教学回合的默认历史。',
    parameters: readInteractiveLabParams,
    executionMode: 'parallel',
    replay: 'safe',
    async execute(_toolCallId, params, signal) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const lab = await ctx.labService.findLabInSession(params.labId, ctx.sessionId);
      if (!lab) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                status: 'not_found',
                errors: [`当前会话中不存在课件「${params.labId}」，未读取到源码。`],
                note: '只能读取当前会话内已保存的课件；请确认目标课件 ID。',
              }),
            },
          ],
          details: { summary: `未找到当前会话的课件：${params.labId}` },
          isError: true,
        };
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              labId: lab.id,
              title: lab.title,
              sectionId: lab.sectionId,
              objective: lab.objective,
              prompt: lab.prompt,
              status: lab.status,
              updatedAt: lab.updatedAt,
              html: lab.html,
            }),
          },
        ],
        details: { summary: `已读取交互式课件「${lab.title}」` },
      };
    },
  };
}
