import { buildInitialMessages, buildLiveWelcomeMessages } from '../workbench-messages';
import { INITIAL_BRIDGE, INITIAL_HEALING } from './defaults';
import type { ResetActions, WorkbenchDataState, WorkbenchSliceCreator } from './types';

/**
 * 创建会话运行时统一复位切片：各入口共用同一份清理语义。
 * @returns
 */
export const createResetSlice: WorkbenchSliceCreator<ResetActions> = (set) => ({
  resetSessionRuntime: (options) => {
    const common = {
      sessionLoadError: null,
      activeSessionId: null,
      sessionLabs: [],
      activeLabId: null,
      sessionLesson: null,
      recentLessonChange: null,
      pendingSelectionQuote: null,
      pendingScrollSectionId: null,
      stageMode: 'reading',
      lessonTocOpen: false,
      healing: INITIAL_HEALING,
      regeneratingLabId: null,
      bridge: INITIAL_BRIDGE,
      lastAutoSwitchedLabId: null,
      isStreaming: false,
      totalTokens: 0,
      hasUnreadChat: false,
    } satisfies Partial<WorkbenchDataState>;

    if (options.mode === 'demo') {
      set({
        ...common,
        activeSessionKind: 'demo',
        activeDemo: options.demoId,
        messages: buildInitialMessages(options.demoId),
      });
      return;
    }

    set({
      ...common,
      activeSessionKind: 'live',
      messages: options.modelConfig
        ? buildLiveWelcomeMessages(options.modelConfig, `empty-${Date.now()}`)
        : [
            {
              id: `live-empty-${Date.now()}`,
              role: 'tutor',
              tag: 'Pi 实时私教已就绪',
              text: '新会话已就绪，输入你的第一个问题即可开始实时私教对话。',
              timestamp: '刚刚',
            },
          ],
    });
  },
});
