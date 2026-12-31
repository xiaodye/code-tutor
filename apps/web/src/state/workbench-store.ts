import type {
  BridgeSnapshot,
  DemoId,
  InteractiveLab,
  LessonChangeKind,
  LessonDocument,
  LessonSelectionQuote,
  LessonStageMode,
  PublicModelConfig,
  SandboxRuntimeErrorMessage,
} from '@code-tutor/shared';
import { createStore } from 'zustand/vanilla';
import { useLayoutStore } from './layout-store';
import {
  buildInitialMessages,
  buildLiveWelcomeMessages,
  type ChatMessage,
} from './workbench-messages';

/** 统一设置弹窗内部的一级分区标签 */
export type SettingsTab = 'model' | 'appearance' | 'status';

/** 当前激活会话的来源分类（内置只读示例或个人可写会话） */
export type ActiveSessionKind = 'demo' | 'live';

/** 宿主端聚合的 TutorBridge 双通道运行状态快照 */
export interface BridgeTelemetry {
  /** 已防抖接收的静默 syncState 累计次数 */
  syncCount: number;
  /** 已接收的主动 emitMilestone 累计次数 */
  milestoneCount: number;
  /** 最近一次桥接事件的原因标识 */
  lastReason: string;
  /** 最近一次同步的交互课件画布状态快照 */
  snapshot: BridgeSnapshot | null;
}

/** 交互课件 Self-Healing 自修复实时状态 */
export interface LabHealingState {
  /** 自修复生命周期阶段 */
  status: 'idle' | 'healing' | 'healed' | 'failed';
  /** 当前累计自动修复次数 */
  attempt: number;
  /** 最大允许自动修复上限（默认 2） */
  maxAttempts: number;
  /** 是否已达到上限触发熔断降级 */
  circuitBroken: boolean;
  /** 轻量横幅提示文案 */
  message: string;
  /** 最近一次捕获到的原始运行时错误信息（用于降级卡片展示与手动重试） */
  lastRuntimeError: SandboxRuntimeErrorMessage | null;
}

/** 最近一次活教材局部变更的定位提示 */
export interface RecentLessonChange {
  /** 本次变更涉及的活教材章节 ID 列表 */
  sectionIds: string[];
  /** 变更类型（新建、补丁或重写等） */
  changeKind: LessonChangeKind;
  /** 面向学习者的变更摘要 */
  summary: string;
}

/** 工作台运行时 store 持有的状态数据 */
export interface WorkbenchDataState {
  /** 窄屏覆盖式会话抽屉是否展开（桌面端不生效） */
  compactDrawerOpen: boolean;
  /** 设置弹窗是否打开 */
  isSettingsOpen: boolean;
  /** 设置弹窗当前分区 */
  settingsTab: SettingsTab;
  /** 当前激活会话来源：内置只读示例或个人实时会话 */
  activeSessionKind: ActiveSessionKind;
  /** 当前选中的内置只读示例 ID */
  activeDemo: DemoId;
  /** 内置示例激活态是否已由登录态或 URL 确认 */
  isDemoViewConfirmed: boolean;
  /** 当前激活的个人会话 ID（未激活个人会话时为 null） */
  activeSessionId: string | null;
  /** 会话详情加载失败类型（404 与其他错误区分） */
  sessionLoadError: 'not_found' | 'error' | null;
  /** 学习舞台当前模式：阅读活教材或操作交互课件 */
  stageMode: LessonStageMode;
  /** 活教材章节目录是否展开 */
  lessonTocOpen: boolean;
  /** 待滚动的活教材章节 ID（滚动完成后清空） */
  pendingScrollSectionId: string | null;
  /** 待随下一回合发送的活教材划词引用 */
  pendingSelectionQuote: LessonSelectionQuote | null;
  /** 左侧对话消息列表 */
  messages: ChatMessage[];
  /** 是否有进行中的流式回复 */
  isStreaming: boolean;
  /** 当前会话累计 Token 用量 */
  totalTokens: number;
  /** 对话面板收起期间是否积累了未读私教消息 */
  hasUnreadChat: boolean;
  /** 当前会话的交互课件列表 */
  sessionLabs: InteractiveLab[];
  /** 当前选中的交互课件 ID */
  activeLabId: string | null;
  /** 当前会话的活教材文档 */
  sessionLesson: LessonDocument | null;
  /** 最近一次活教材局部变更的定位提示 */
  recentLessonChange: RecentLessonChange | null;
  /** 最近一次由后端事件触发自动切换的课件 ID */
  lastAutoSwitchedLabId: string | null;
  /** 课件自修复实时状态 */
  healing: LabHealingState;
  /** 正在重新生成的课件 ID */
  regeneratingLabId: string | null;
  /** 沙箱桥接遥测快照 */
  bridge: BridgeTelemetry;
}

/** 工作台运行时 store 的同步动作集合 */
export interface WorkbenchSyncActions {
  /** 设置窄屏会话抽屉展开态 */
  setCompactDrawerOpen: (open: boolean) => void;
  /** 设置当前激活会话来源（demo | live） */
  setActiveSessionKind: (kind: ActiveSessionKind) => void;
  /** 设置当前内置示例 ID */
  setActiveDemo: (demo: DemoId) => void;
  /** 设置内置示例激活态确认标记 */
  setIsDemoViewConfirmed: (confirmed: boolean) => void;
  /** 设置当前激活的个人会话 ID */
  setActiveSessionId: (sessionId: string | null) => void;
  /** 设置会话详情加载失败类型 */
  setSessionLoadError: (error: 'not_found' | 'error' | null) => void;
  /** 切换舞台模式：非阅读模式会收起目录并展开舞台（面向用户操作） */
  setStageMode: (mode: LessonStageMode) => void;
  /** 仅更新舞台模式，不联动目录与面板（用于会话加载与复位） */
  setStageModeDirect: (mode: LessonStageMode) => void;
  /** 设置活教材目录展开态 */
  setLessonTocOpen: (open: boolean) => void;
  /** 设置待滚动章节 ID */
  setPendingScrollSectionId: (sectionId: string | null) => void;
  /** 请求滚动到指定章节并展开学习舞台 */
  requestScrollToSection: (sectionId: string) => void;
  /** 清除待滚动章节 */
  clearScrollToSection: () => void;
  /** 设置待发送的划词引用；存在引用且对话收起时会展开对话并清除未读 */
  setPendingSelectionQuote: (quote: LessonSelectionQuote | null) => void;
  /** 替换或函数式更新对话消息列表 */
  setMessages: (next: ChatMessage[] | ((previous: ChatMessage[]) => ChatMessage[])) => void;
  /** 追加一条新的本地消息（自动补齐 ID 与相对时间） */
  appendMessage: (message: Omit<ChatMessage, 'id' | 'timestamp'>) => void;
  /** 设置是否处于流式回复 */
  setIsStreaming: (streaming: boolean) => void;
  /** 替换或函数式更新累计 Token 用量 */
  setTotalTokens: (next: number | ((previous: number) => number)) => void;
  /** 设置未读私教消息标记 */
  setHasUnreadChat: (unread: boolean) => void;
  /** 替换或函数式更新会话交互课件列表 */
  setSessionLabs: (
    next: InteractiveLab[] | ((previous: InteractiveLab[]) => InteractiveLab[]),
  ) => void;
  /** 设置当前选中的交互课件 ID */
  setActiveLabId: (labId: string | null) => void;
  /** 选择交互课件：重置自愈状态，并在有选中项时切入课件舞台 */
  selectLab: (labId: string | null) => void;
  /** 设置当前会话活教材文档 */
  setSessionLesson: (
    lesson: LessonDocument | null | ((previous: LessonDocument | null) => LessonDocument | null),
  ) => void;
  /** 设置最近一次活教材局部变更提示 */
  setRecentLessonChange: (change: RecentLessonChange | null) => void;
  /** 清除最近一次活教材局部变更提示 */
  clearRecentLessonChange: () => void;
  /** 设置最近一次自动切换课件信号 */
  setLastAutoSwitchedLabId: (labId: string | null) => void;
  /** 清除自动切换课件信号 */
  clearAutoSwitchSignal: () => void;
  /** 替换或函数式更新课件自修复状态 */
  setHealing: (next: LabHealingState | ((previous: LabHealingState) => LabHealingState)) => void;
  /** 设置正在重新生成的课件 ID */
  setRegeneratingLabId: (labId: string | null) => void;
  /** 替换或函数式更新沙箱桥接遥测 */
  setBridge: (next: BridgeTelemetry | ((previous: BridgeTelemetry) => BridgeTelemetry)) => void;
  /** 设置设置弹窗是否打开 */
  setIsSettingsOpen: (open: boolean) => void;
  /** 设置设置弹窗当前分区 */
  setSettingsTab: (tab: SettingsTab) => void;
  /** 打开设置弹窗并定位到指定分区（默认模型配置） */
  openSettings: (tab?: SettingsTab) => void;
  /** 关闭设置弹窗 */
  closeSettings: () => void;
  /** 切换到内置只读示例并重置示例会话现场 */
  selectDemoSession: (demo: DemoId) => void;
  /** 切换对话面板展开态，并在展开时清除未读 */
  toggleChatPanel: () => void;
  /** 进入个人实时会话空白就绪态（无活动会话） */
  enterEmptyLiveState: (modelConfig: PublicModelConfig | null) => void;
}

/** 工作台运行时 store 暴露的完整状态与同步动作 */
export interface WorkbenchStoreState extends WorkbenchDataState, WorkbenchSyncActions {}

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

function createInitialWorkbenchState(): WorkbenchDataState {
  return {
    compactDrawerOpen: false,
    isSettingsOpen: false,
    settingsTab: 'model',
    activeSessionKind: 'demo',
    activeDemo: 'dijkstra',
    isDemoViewConfirmed: false,
    activeSessionId: null,
    sessionLoadError: null,
    stageMode: 'reading',
    lessonTocOpen: false,
    pendingScrollSectionId: null,
    pendingSelectionQuote: null,
    messages: buildInitialMessages('dijkstra'),
    isStreaming: false,
    totalTokens: 0,
    hasUnreadChat: false,
    sessionLabs: [],
    activeLabId: null,
    sessionLesson: null,
    recentLessonChange: null,
    lastAutoSwitchedLabId: null,
    healing: INITIAL_HEALING,
    regeneratingLabId: null,
    bridge: INITIAL_BRIDGE,
  };
}

/**
 * 创建一个按 Provider 实例隔离的工作台运行时 store（仅内存，不持久化）。
 * 同步状态转换集中在动作中；网络、SSE 与生命周期编排留在 Provider 层。
 * @returns
 */
export function createWorkbenchStore() {
  return createStore<WorkbenchStoreState>()((set) => ({
    ...createInitialWorkbenchState(),
    setCompactDrawerOpen: (open) => set({ compactDrawerOpen: open }),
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
    setMessages: (next) =>
      set((state) => ({
        messages: typeof next === 'function' ? next(state.messages) : next,
      })),
    appendMessage: (message) =>
      set((state) => ({
        messages: [
          ...state.messages,
          {
            ...message,
            id: `msg-${Date.now()}-${state.messages.length}`,
            timestamp: '刚刚',
          },
        ],
      })),
    setIsStreaming: (streaming) => set({ isStreaming: streaming }),
    setTotalTokens: (next) =>
      set((state) => ({
        totalTokens: typeof next === 'function' ? next(state.totalTokens) : next,
      })),
    setHasUnreadChat: (unread) => set({ hasUnreadChat: unread }),
    setSessionLabs: (next) =>
      set((state) => ({
        sessionLabs: typeof next === 'function' ? next(state.sessionLabs) : next,
      })),
    setActiveLabId: (labId) => set({ activeLabId: labId }),
    selectLab: (labId) => {
      set({ activeLabId: labId, healing: INITIAL_HEALING });
      if (labId) {
        set({ stageMode: 'lab' });
        useLayoutStore.getState().openStagePanel();
      }
    },
    setSessionLesson: (next) =>
      set((state) => ({
        sessionLesson: typeof next === 'function' ? next(state.sessionLesson) : next,
      })),
    setRecentLessonChange: (change) => set({ recentLessonChange: change }),
    clearRecentLessonChange: () => set({ recentLessonChange: null }),
    setLastAutoSwitchedLabId: (labId) => set({ lastAutoSwitchedLabId: labId }),
    clearAutoSwitchSignal: () => set({ lastAutoSwitchedLabId: null }),
    setHealing: (next) =>
      set((state) => ({
        healing: typeof next === 'function' ? next(state.healing) : next,
      })),
    setRegeneratingLabId: (labId) => set({ regeneratingLabId: labId }),
    setBridge: (next) =>
      set((state) => ({
        bridge: typeof next === 'function' ? next(state.bridge) : next,
      })),
    setIsSettingsOpen: (open) => set({ isSettingsOpen: open }),
    setSettingsTab: (tab) => set({ settingsTab: tab }),
    openSettings: (tab = 'model') => set({ isSettingsOpen: true, settingsTab: tab }),
    closeSettings: () => set({ isSettingsOpen: false }),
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
    toggleChatPanel: () => {
      const layout = useLayoutStore.getState();
      if (layout.chatOpen && !layout.stageOpen) return;
      const willOpen = !layout.chatOpen;
      layout.toggleChatPanel();
      if (willOpen) {
        set({ hasUnreadChat: false });
      }
    },
    enterEmptyLiveState: (modelConfig) =>
      set({
        sessionLoadError: null,
        activeSessionKind: 'live',
        activeSessionId: null,
        sessionLabs: [],
        activeLabId: null,
        sessionLesson: null,
        recentLessonChange: null,
        pendingSelectionQuote: null,
        stageMode: 'reading',
        healing: INITIAL_HEALING,
        bridge: INITIAL_BRIDGE,
        messages: modelConfig
          ? buildLiveWelcomeMessages(modelConfig, `empty-${Date.now()}`)
          : [
              {
                id: `live-empty-${Date.now()}`,
                role: 'tutor',
                tag: 'Pi 实时私教已就绪',
                text: '新会话已就绪，输入你的第一个问题即可开始实时私教对话。',
                timestamp: '刚刚',
              },
            ],
      }),
  }));
}

/** 工作台运行时 store 实例类型 */
export type WorkbenchStoreApi = ReturnType<typeof createWorkbenchStore>;
