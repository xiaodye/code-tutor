import type { ResearchStepRecord } from '@warm-tutor/shared';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { str } from '@earendil-works/pi-schema';
import type { ResearchService } from '../../services/research.service.js';
import { openToolObject, type TutorToolDetails } from './types.js';

const fetchWebpageParams = openToolObject({
  url: str({ description: '需要精读的 HTTP/HTTPS 网页地址' }),
});

/**
 * 创建 `fetch_webpage` 原生 Pi 只读网页正文抓取工具（声明 `executionMode: 'parallel'` 与 `replay: 'safe'`）：
 * 抓取前通过 Pi 原生 `onUpdate` 上报 `running` 态调研步骤，结束时通过 `details` 回传终态步骤与摘要。
 * @param researchService 自主联网调研服务
 * @returns
 */
export function createFetchWebpageTool(
  researchService: ResearchService,
): AgentTool<typeof fetchWebpageParams, TutorToolDetails> {
  return {
    name: 'fetch_webpage',
    label: '正在精读目标网页正文...',
    description:
      '安全抓取公网 HTTP/HTTPS 网页正文并清洗为紧凑 Markdown/纯文本。遇到内网拦截、超时或反爬返回软失败。',
    parameters: fetchWebpageParams,
    executionMode: 'parallel',
    replay: 'safe',
    async execute(toolCallId, params, signal, onUpdate) {
      let domain = params.url;
      try {
        domain = new URL(params.url).hostname.replace(/^www\./, '');
      } catch {
        // 保留原始文本用于展示
      }

      onUpdate?.({
        content: [],
        details: {
          researchStep: {
            stepId: toolCallId,
            kind: 'fetch',
            queryOrUrl: params.url,
            domain,
            status: 'running',
          },
        },
      });

      const result = await researchService.fetchWebpage(params.url, { signal });

      const finalStep: ResearchStepRecord = {
        stepId: toolCallId,
        kind: 'fetch',
        queryOrUrl: result.url,
        domain: result.domain || domain,
        title: result.title || undefined,
        status: result.ok ? 'done' : 'skipped',
        note: result.ok
          ? result.truncated
            ? '已提取正文摘要（已截断）'
            : '已提取正文'
          : result.error,
      };

      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        details: {
          researchStep: finalStep,
          summary:
            finalStep.status === 'done'
              ? `已研读：${finalStep.title ?? finalStep.domain ?? finalStep.queryOrUrl}`
              : `跳过来源：${finalStep.domain ?? finalStep.queryOrUrl}`,
        },
      };
    },
  };
}
