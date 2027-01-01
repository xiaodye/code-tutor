import type { AgentTool } from '@earendil-works/pi-agent-core';
import { str } from '@earendil-works/pi-schema';
import { openToolObject, type TutorToolContext, type TutorToolDetails } from './types.js';

const createInteractiveLabParams = openToolObject({
  sectionId: str({ description: '锚定在活教材中的目标章节 sectionId' }),
  title: str({ description: '实验标题' }),
  objective: str({ description: '实验教学目标摘要' }),
  prompt: str({
    description:
      '交互参数、动态图表、模拟器或测验详细要求；确需三维空间直觉时写明三维观察视角与空间参数并使用 window.THREE，否则优先 2D',
  }),
});

/**
 * 创建章节课件占位，启动后台生成并返回精简的课件元数据。
 * @param ctx 私教工具精简领域依赖上下文
 * @returns
 */
export function createCreateInteractiveLabTool(
  ctx: TutorToolContext,
): AgentTool<typeof createInteractiveLabParams, TutorToolDetails> {
  return {
    name: 'create_interactive_lab',
    label: '正在构建新章节交互式课件...',
    description:
      '在活教材指定章节下新增一个交互式课件入口卡，并在后台通过独立模型子调用异步生成交互式课件（空间问题可用沙箱离线注入的 window.THREE，否则优先 2D；严禁将 HTML 写入主对话）。',
    parameters: createInteractiveLabParams,
    executionMode: 'sequential',
    replay: 'never',
    async execute(_toolCallId, params, signal) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const backgroundLab = await ctx.labService.startBackgroundLab({
        sessionId: ctx.sessionId,
        turnId: ctx.turnId,
        sectionId: params.sectionId,
        title: params.title,
        objective: params.objective,
        prompt: params.prompt,
        modelConfig: ctx.modelConfig,
        signal: ctx.turnSignal ?? signal,
      });

      const { placeholder } = backgroundLab;
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              labId: placeholder.id,
              sectionId: placeholder.sectionId,
              title: placeholder.title,
              status: 'generating',
              note: '实验骨架占位已插入目标章节，后台独立子调用正在生成。请在对话中用 1~2 句告知用户即可，严禁输出 HTML。',
            }),
          },
        ],
        details: {
          summary: `已新增交互式课件「${placeholder.title}」`,
          backgroundLab: {
            ...backgroundLab,
            cardIdSuffix: 'new-lab',
            readySummary: `已在 §${placeholder.sectionId} 新增交互式课件「${placeholder.title}」`,
          },
        },
      };
    },
  };
}
