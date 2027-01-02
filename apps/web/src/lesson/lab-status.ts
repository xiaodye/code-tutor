import type { InteractiveLabStatus } from '@warm-tutor/shared';

/**
 * 将历史课件状态收敛为当前可展示状态：历史 generating / healing 有可用 HTML 时视为 ready，
 * 无 HTML 时视为 failed；本次重做进行中返回 generating。
 * @param status 持久化的课件状态
 * @param hasHtml 是否已有可用 HTML
 * @param isRegenerating 当前是否正在对该课件执行重做回合
 * @returns
 */
export function resolveDisplayedLabStatus(
  status: InteractiveLabStatus,
  hasHtml: boolean,
  isRegenerating = false,
): InteractiveLabStatus {
  if (isRegenerating) return 'generating';
  if (status === 'generating' || status === 'healing') {
    return hasHtml ? 'ready' : 'failed';
  }
  return status;
}
