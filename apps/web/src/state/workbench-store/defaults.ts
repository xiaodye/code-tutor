import type { BridgeTelemetry, LabHealingState } from './types';

/** 初始桥接遥测快照 */
export const INITIAL_BRIDGE: BridgeTelemetry = {
  syncCount: 0,
  milestoneCount: 0,
  lastReason: 'idle',
  snapshot: null,
};

/** 初始课件自修复状态 */
export const INITIAL_HEALING: LabHealingState = {
  status: 'idle',
  attempt: 0,
  maxAttempts: 2,
  circuitBroken: false,
  message: '',
  lastRuntimeError: null,
};
