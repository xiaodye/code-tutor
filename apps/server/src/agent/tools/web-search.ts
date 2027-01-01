import type { ResearchStepRecord } from '@warm-tutor/shared';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { num, opt, str } from '@earendil-works/pi-schema';
import type { ResearchService } from '../../services/research.service.js';
import { openToolObject, type TutorToolDetails } from './types.js';

const webSearchParams = openToolObject({
  query: str({ description: '精炼的检索关键词' }),
  maxResults: opt(num({ description: '返回结果数量上限（1~8）', minimum: 1, maximum: 8 })),
});

/**
 * 创建 `web_search` 原生 Pi 只读联网检索工具（声明 `executionMode: 'parallel'` 与 `replay: 'safe'`）：
 * 检索前通过 Pi 原生 `onUpdate` 上报 `running` 态调研步骤，结束时通过 `details` 回传终态步骤与摘要。
 * @param researchService 自主联网调研服务
 * @returns
 */
export function createWebSearchTool(
  researchService: ResearchService,
): AgentTool<typeof webSearchParams, TutorToolDetails> {
  return {
    name: 'web_search',
    label: '正在自主联网检索资料...',
    description:
      '通过本地自托管 SearXNG 执行联网检索，返回去重后的标题、URL 与精简摘要。不可用时返回软失败提示。',
    parameters: webSearchParams,
    executionMode: 'parallel',
    replay: 'safe',
    async execute(toolCallId, params, signal, onUpdate) {
      onUpdate?.({
        content: [],
        details: {
          researchStep: {
            stepId: toolCallId,
            kind: 'search',
            queryOrUrl: params.query,
            status: 'running',
          },
        },
      });

      const result = await researchService.webSearch(params.query, {
        maxResults: params.maxResults,
        signal,
      });

      const finalStep: ResearchStepRecord = {
        stepId: toolCallId,
        kind: 'search',
        queryOrUrl: params.query,
        status: result.ok ? 'done' : 'skipped',
        resultCount: result.results.length,
        note: result.ok ? `找到 ${result.results.length} 条结果` : result.error,
      };

      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        details: {
          researchStep: finalStep,
          summary:
            finalStep.status === 'done'
              ? `检索完成：${finalStep.queryOrUrl}（${finalStep.resultCount ?? 0} 条）`
              : `检索已降级：${finalStep.queryOrUrl}`,
        },
      };
    },
  };
}
