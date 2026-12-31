import { createStore } from 'zustand/vanilla';
import { createChatSlice } from './workbench-store/chat-slice';
import { createResetSlice } from './workbench-store/reset-slice';
import { createSessionViewSlice } from './workbench-store/session-view-slice';
import { createStageSlice } from './workbench-store/stage-slice';
import type { WorkbenchStoreState } from './workbench-store/types';
import { createWorkbenchUiSlice } from './workbench-store/ui-slice';

export { INITIAL_BRIDGE, INITIAL_HEALING } from './workbench-store/defaults';
export type {
  ActiveSessionKind,
  BridgeTelemetry,
  ChatActions,
  ChatState,
  LabHealingState,
  RecentLessonChange,
  ResetActions,
  ResetSessionRuntimeOptions,
  SessionViewActions,
  SessionViewState,
  SettingsTab,
  StageActions,
  StageState,
  WorkbenchDataState,
  WorkbenchSliceCreator,
  WorkbenchStoreState,
  WorkbenchSyncActions,
  WorkbenchUiActions,
  WorkbenchUiState,
} from './workbench-store/types';

/**
 * 创建一个按 Provider 实例隔离的工作台运行时 store（仅内存，不持久化）。
 * 状态与同步动作由会话视图、对话、课件教材、工作台界面与统一复位切片组合而成；
 * 网络、SSE 与生命周期编排留在 Provider 层。
 * @returns
 */
export function createWorkbenchStore() {
  return createStore<WorkbenchStoreState>()((set, get, api) => ({
    ...createSessionViewSlice(set, get, api),
    ...createChatSlice(set, get, api),
    ...createStageSlice(set, get, api),
    ...createWorkbenchUiSlice(set, get, api),
    ...createResetSlice(set, get, api),
  }));
}

/** 工作台运行时 store 实例类型 */
export type WorkbenchStoreApi = ReturnType<typeof createWorkbenchStore>;
