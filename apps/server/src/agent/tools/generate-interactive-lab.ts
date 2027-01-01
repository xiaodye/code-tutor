import type { AgentTool } from '@earendil-works/pi-agent-core';
import { str } from '@earendil-works/pi-schema';
import { openToolObject, type TutorToolContext, type TutorToolDetails } from './types.js';

const generateInteractiveLabParams = openToolObject({
  title: str({ description: '课件标题' }),
  objective: str({ description: '核心教学目标' }),
  prompt: str({
    description:
      '交互参数、步进控制与可视化细节要求；涉及三维空间几何、天体运动、分子构型或三维物理场时，明确三维观察视角与可调空间参数并使用 window.THREE，其余概念保持 2D 表达',
  }),
});

/**
 * 创建 `generate_interactive_lab` 原生 Pi 工具：同步触发独立子调用生成单文件交互式课件，
 * 仅向主对话回传精简元数据，通过 `details` 上报持久化课件与摘要。
 * @param ctx 私教工具精简领域依赖上下文
 * @returns
 */
export function createGenerateInteractiveLabTool(
  ctx: TutorToolContext,
): AgentTool<typeof generateInteractiveLabParams, TutorToolDetails> {
  return {
    name: 'generate_interactive_lab',
    label: '正在生成交互式课件...',
    description:
      '通过独立模型子调用生成单文件自包含交互式 HTML/Canvas/SVG 实验课件（确需立体视角时使用沙箱离线注入的 window.THREE，2D 能讲清优先 2D），仅返回精简元数据。',
    parameters: generateInteractiveLabParams,
    executionMode: 'sequential',
    replay: 'never',
    async execute(_toolCallId, params, signal) {
      const lab = await ctx.labService.generateLab({
        sessionId: ctx.sessionId,
        turnId: ctx.turnId,
        title: params.title,
        objective: params.objective,
        prompt: params.prompt,
        modelConfig: ctx.modelConfig,
        signal,
      });

      // 架构不变量：严禁将完整 HTML 写入主对话历史，只回传精简元数据
      const compactMetadata =
        lab.status === 'failed'
          ? {
              labId: lab.id,
              title: lab.title,
              objective: lab.objective,
              status: lab.status,
              lastError: lab.lastError,
              note: '交互式课件生成校验未通过并已标记为失败态，右侧舞台已展示失败原因与「重新生成」按钮，请简短告知学习者可点击重新生成。',
            }
          : {
              labId: lab.id,
              title: lab.title,
              objective: lab.objective,
              status: lab.status,
              note: '交互式课件已生成并自动呈现在右侧动态舞台，请围绕该课件引导学习者操作。',
            };

      return {
        content: [{ type: 'text', text: JSON.stringify(compactMetadata) }],
        details: {
          lab,
          summary: `已生成交互式课件「${lab.title}」`,
        },
      };
    },
  };
}
