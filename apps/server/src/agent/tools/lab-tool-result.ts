import type { AgentToolResult } from '@earendil-works/pi-agent-core';
import type { TutorToolDetails } from './types.js';

/**
 * 构造课件读写工具的可读失败结果：模型收到诊断，前端工具轨迹展示摘要，且不落库候选。
 * @param input 失败分类、诊断列表、下一步提示与工具轨迹摘要
 * @returns
 */
export function createLabInvalidResult(input: {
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
