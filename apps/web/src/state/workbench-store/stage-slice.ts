import { useLayoutStore } from '../layout-store';
import { INITIAL_BRIDGE } from './defaults';
import type { StageActions, StageState, WorkbenchSliceCreator } from './types';
import { resolveUpdater } from './updater';

/** 课件与教材切片的状态与动作组合 */
export type StageSlice = StageState & StageActions;

/**
 * 创建课件与教材切片：持有交互课件、活教材、运行时诊断与桥接遥测。
 * @returns
 */
export const createStageSlice: WorkbenchSliceCreator<StageSlice> = (set) => ({
  sessionLabs: [],
  activeLabId: null,
  sessionLesson: null,
  recentLessonChange: null,
  lastAutoSwitchedLabId: null,
  labRuntimeErrors: {},
  regeneratingLabId: null,
  bridge: INITIAL_BRIDGE,
  setSessionLabs: (next) =>
    set((state) => ({
      sessionLabs: resolveUpdater(state.sessionLabs, next),
    })),
  setActiveLabId: (labId) => set({ activeLabId: labId }),
  selectLab: (labId) => {
    set({ activeLabId: labId });
    if (labId) {
      set({ stageMode: 'lab' });
      useLayoutStore.getState().openStagePanel();
    }
  },
  setSessionLesson: (next) =>
    set((state) => ({
      sessionLesson: resolveUpdater(state.sessionLesson, next),
    })),
  setRecentLessonChange: (change) => set({ recentLessonChange: change }),
  clearRecentLessonChange: () => set({ recentLessonChange: null }),
  setLastAutoSwitchedLabId: (labId) => set({ lastAutoSwitchedLabId: labId }),
  clearAutoSwitchSignal: () => set({ lastAutoSwitchedLabId: null }),
  setLabRuntimeError: (diagnostic) =>
    set((state) => ({
      labRuntimeErrors: { ...state.labRuntimeErrors, [diagnostic.labId]: diagnostic },
    })),
  clearLabRuntimeError: (labId) =>
    set((state) => {
      if (!(labId in state.labRuntimeErrors)) return state;
      const next = { ...state.labRuntimeErrors };
      delete next[labId];
      return { labRuntimeErrors: next };
    }),
  clearAllLabRuntimeErrors: () => set({ labRuntimeErrors: {} }),
  setRegeneratingLabId: (labId) => set({ regeneratingLabId: labId }),
  setBridge: (next) =>
    set((state) => ({
      bridge: resolveUpdater(state.bridge, next),
    })),
});
