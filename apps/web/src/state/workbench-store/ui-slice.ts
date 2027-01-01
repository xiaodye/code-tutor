import type { WorkbenchSliceCreator, WorkbenchUiActions, WorkbenchUiState } from './types';

/** 工作台界面切片的状态与动作组合 */
export type WorkbenchUiSlice = WorkbenchUiState & WorkbenchUiActions;

/**
 * 创建工作台界面切片：持有窄屏会话抽屉与设置弹窗状态。
 * @returns
 */
export const createWorkbenchUiSlice: WorkbenchSliceCreator<WorkbenchUiSlice> = (set) => ({
  compactDrawerOpen: false,
  isSettingsOpen: false,
  settingsTab: 'general',
  setCompactDrawerOpen: (open) => set({ compactDrawerOpen: open }),
  setIsSettingsOpen: (open) => set({ isSettingsOpen: open }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  openSettings: (tab = 'general') => set({ isSettingsOpen: true, settingsTab: tab }),
  closeSettings: () => set({ isSettingsOpen: false }),
});
