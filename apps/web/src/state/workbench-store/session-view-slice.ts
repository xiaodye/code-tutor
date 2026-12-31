import { useLayoutStore } from '../layout-store';
import { buildInitialMessages } from '../workbench-messages';
import { INITIAL_BRIDGE, INITIAL_HEALING } from './defaults';
import type { SessionViewActions, SessionViewState, WorkbenchSliceCreator } from './types';

/** 会话视图切片的状态与动作组合 */
export type SessionViewSlice = SessionViewState & SessionViewActions;

/**
 * 创建会话视图切片：持有当前会话来源、示例选择、舞台模式与划词引用。
 * @returns
 */
export const createSessionViewSlice: WorkbenchSliceCreator<SessionViewSlice> = (set) => ({
  activeSessionKind: 'demo',
  activeDemo: 'dijkstra',
  isDemoViewConfirmed: false,
  activeSessionId: null,
  sessionLoadError: null,
  stageMode: 'reading',
  lessonTocOpen: false,
  pendingScrollSectionId: null,
  pendingSelectionQuote: null,
  setActiveSessionKind: (kind) => set({ activeSessionKind: kind }),
  setActiveDemo: (demo) => set({ activeDemo: demo }),
  setIsDemoViewConfirmed: (confirmed) => set({ isDemoViewConfirmed: confirmed }),
  setActiveSessionId: (sessionId) => set({ activeSessionId: sessionId }),
  setSessionLoadError: (error) => set({ sessionLoadError: error }),
  setStageMode: (mode) => {
    set({ stageMode: mode });
    if (mode !== 'reading') {
      set({ lessonTocOpen: false });
      useLayoutStore.getState().openStagePanel();
    }
  },
  setStageModeDirect: (mode) => set({ stageMode: mode }),
  setLessonTocOpen: (open) => set({ lessonTocOpen: open }),
  setPendingScrollSectionId: (sectionId) => set({ pendingScrollSectionId: sectionId }),
  requestScrollToSection: (sectionId) => {
    set((state) => ({
      pendingScrollSectionId: sectionId,
      stageMode: state.stageMode === 'lab' ? 'reading' : state.stageMode,
    }));
    useLayoutStore.getState().openStagePanel();
  },
  clearScrollToSection: () => set({ pendingScrollSectionId: null }),
  setPendingSelectionQuote: (quote) => {
    set({ pendingSelectionQuote: quote });
    if (quote && !useLayoutStore.getState().chatOpen) {
      useLayoutStore.getState().setChatOpen(true);
      set({ hasUnreadChat: false });
    }
  },
  selectDemoSession: (demo) =>
    set({
      activeSessionKind: 'demo',
      activeDemo: demo,
      isDemoViewConfirmed: true,
      activeLabId: null,
      stageMode: 'reading',
      lessonTocOpen: false,
      pendingScrollSectionId: null,
      healing: INITIAL_HEALING,
      bridge: INITIAL_BRIDGE,
      messages: buildInitialMessages(demo),
    }),
});
