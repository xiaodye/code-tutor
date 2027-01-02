import type { BridgeTelemetry } from './types';

/** 初始桥接遥测快照 */
export const INITIAL_BRIDGE: BridgeTelemetry = {
  syncCount: 0,
  milestoneCount: 0,
  lastReason: 'idle',
  snapshot: null,
};
