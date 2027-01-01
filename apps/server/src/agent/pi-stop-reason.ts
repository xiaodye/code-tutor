import type { StopReason } from '@earendil-works/pi-ai';

/**
 * 判断 Pi 模型结束原因是否表示输出未完整结束（`stop` 与 `toolUse` 之外的任意原因）。
 * @param stopReason Pi 模型结束原因
 * @returns 输出是否未完整结束
 */
export function isIncompletePiStopReason(stopReason: StopReason | undefined): boolean {
  return stopReason !== undefined && stopReason !== 'stop' && stopReason !== 'toolUse';
}
