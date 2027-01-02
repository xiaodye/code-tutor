import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import { opt, str } from '@earendil-works/pi-schema';
import { validateAndExtractLabHtml } from '../lab-html-validator.js';
import { openToolObject, type TutorToolContext, type TutorToolDetails } from './types.js';

const createInteractiveLabParams = openToolObject({
  title: str({ description: '课件标题' }),
  objective: str({ description: '核心教学目标摘要' }),
  prompt: opt(str({ description: '交互与可视化需求摘要，用于后续重新生成时复用' })),
  sectionId: opt(
    str({
      description:
        '可选：锚定在活教材中的目标章节 sectionId，必须已存在于当前会话已保存的教材；独立课件省略',
    }),
  ),
  html: str({
    description:
      '完整单文件 HTML 源码（以 <!DOCTYPE html> 开头、</html> 结尾，内联 style/script，严禁外部资源）；需一次提交完整候选',
  }),
});

/** 构造创建工具的可读失败结果：模型收到诊断，前端工具轨迹展示摘要，且不落库候选 */
function createInvalidResult(input: {
  /** 机器可读失败分类 */
  status: string;
  /** 具体诊断列表，交回主 Agent 修正候选 */
  errors: string[];
  /** 面向主 Agent 的下一步提示 */
  note: string;
  /** 面向学习者的工具轨迹摘要 */
  summary: string;
}): AgentToolResult<TutorToolDetails> {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          status: input.status,
          errors: input.errors,
          note: input.note,
        }),
      },
    ],
    details: { summary: input.summary },
    isError: true,
  };
}

/**
 * 创建 `create_interactive_lab` 原生 Pi 工具：校验主 Agent 提交的完整单文件 HTML，
 * 通过后直接持久化为可用课件；校验失败或章节锚点无效时把具体诊断返回模型，由同一轮修正后重提。
 * @param ctx 私教工具精简领域依赖上下文
 * @returns
 */
export function createCreateInteractiveLabTool(
  ctx: TutorToolContext,
): AgentTool<typeof createInteractiveLabParams, TutorToolDetails> {
  return {
    name: 'create_interactive_lab',
    label: '正在创建交互式课件...',
    description:
      '提交完整单文件 HTML 创建交互式课件（可锚定当前会话活教材已保存的章节）。工具会做静态完整性、脚本语法与离线约束校验：失败时返回诊断且不保存，请按诊断修正后再次调用本工具；成功后仅返回课件 ID、状态与摘要。',
    parameters: createInteractiveLabParams,
    executionMode: 'sequential',
    replay: 'never',
    async execute(_toolCallId, params, signal) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const validation = validateAndExtractLabHtml(params.html);
      if (!validation.ok) {
        return createInvalidResult({
          status: 'invalid_html',
          errors: validation.errors,
          note: '候选 HTML 未通过静态校验，未保存。请依据 errors 修正后在同一轮重新调用 create_interactive_lab 提交完整 HTML。',
          summary: `课件校验未通过：${validation.errors[0] ?? 'HTML 不合格'}`,
        });
      }

      if (params.sectionId !== undefined) {
        const lesson = ctx.lessonRepo ? await ctx.lessonRepo.getBySessionId(ctx.sessionId) : null;
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const anchorExists = lesson?.sections.some(
          (section) => section.sectionId === params.sectionId,
        );
        if (!anchorExists) {
          return createInvalidResult({
            status: 'invalid_section_anchor',
            errors: [
              `章节锚点「${params.sectionId}」在当前会话已保存的活教材中不存在，课件未保存。`,
            ],
            note: '请先在当前会话用 create_living_textbook 或 patch_living_textbook 保存该章节，或省略 sectionId 创建独立课件。',
            summary: `课件章节锚点无效：${params.sectionId}`,
          });
        }
      }

      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const lab = await ctx.labService.createLab({
        sessionId: ctx.sessionId,
        turnId: ctx.turnId,
        ...(params.sectionId !== undefined ? { sectionId: params.sectionId } : {}),
        title: params.title,
        objective: params.objective,
        prompt: params.prompt ?? params.objective,
        html: validation.html,
        ...(signal ? { signal } : {}),
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              labId: lab.id,
              title: lab.title,
              sectionId: lab.sectionId,
              status: lab.status,
              note: '交互式课件已通过校验并保存，可用 1~2 句引导学习者体验；不要复述 HTML 源码。',
            }),
          },
        ],
        details: {
          summary: `已创建交互式课件「${lab.title}」`,
          lab,
          changeCard: {
            cardId: `card-${lab.id}-created`,
            targetType: 'lab',
            sectionId: lab.sectionId,
            labId: lab.id,
            summary: `已创建交互式课件「${lab.title}」`,
            changeKind: 'created',
          },
        },
      };
    },
  };
}
