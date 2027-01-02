import type { AgentToolResult } from '@earendil-works/pi-agent-core';
import type { TutorToolDetails } from './types.js';

/** 课件读写工具的机器可读失败分类 */
export type LabToolFailureStatus = 'invalid_html' | 'invalid_section_anchor' | 'not_found';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 判断课件 ID 是否为合法 UUID，避免非法字符串进入数据库查询层。
 * @param value 待校验的课件 ID
 * @returns
 */
export function isValidLabId(value: string): boolean {
  return UUID_RE.test(value);
}

/**
 * 构造课件读写工具的可读失败结果：模型收到诊断，前端工具轨迹展示摘要，且不落库候选。
 * @param input 失败分类、诊断列表、下一步提示与工具轨迹摘要
 * @returns
 */
export function createLabToolErrorResult(input: {
  /** 机器可读失败分类 */
  status: LabToolFailureStatus;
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
