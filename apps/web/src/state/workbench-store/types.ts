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
} from '@warm-tutor/shared';
import type { StateCreator } from 'zustand';
import type { ChatMessage } from '../workbench-messages';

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

/** 会话视图切片：当前激活会话、舞台模式与划词引用等导航状态 */
export interface SessionViewState {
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
}

/** 对话切片：消息流、流式状态、Token 与未读提示 */
export interface ChatState {
  /** 左侧对话消息列表 */
  messages: ChatMessage[];
  /** 是否有进行中的流式回复 */
  isStreaming: boolean;
  /** 当前会话累计 Token 用量 */
  totalTokens: number;
  /** 对话面板收起期间是否积累了未读私教消息 */
  hasUnreadChat: boolean;
}

/** 课件与教材切片：交互课件、活教材、自愈与桥接遥测 */
export interface StageState {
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

/** 工作台界面切片：窄屏抽屉与设置弹窗 */
export interface WorkbenchUiState {
  /** 窄屏覆盖式会话抽屉是否展开（桌面端不生效） */
  compactDrawerOpen: boolean;
  /** 设置弹窗是否打开 */
  isSettingsOpen: boolean;
  /** 设置弹窗当前分区 */
  settingsTab: SettingsTab;
}

/** 工作台运行时 store 持有的全部状态数据（由领域切片组合） */
export interface WorkbenchDataState
  extends SessionViewState, ChatState, StageState, WorkbenchUiState {}

/** 会话视图切片的同步动作 */
export interface SessionViewActions {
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
  /** 切换到内置只读示例并重置示例会话现场 */
  selectDemoSession: (demo: DemoId) => void;
}

/** 对话切片的同步动作 */
export interface ChatActions {
  /** 替换或函数式更新对话消息列表 */
  setMessages: (next: ChatMessage[] | ((previous: ChatMessage[]) => ChatMessage[])) => void;
  /** 设置是否处于流式回复 */
  setIsStreaming: (streaming: boolean) => void;
  /** 替换或函数式更新累计 Token 用量 */
  setTotalTokens: (next: number | ((previous: number) => number)) => void;
  /** 设置未读私教消息标记 */
  setHasUnreadChat: (unread: boolean) => void;
  /** 切换对话面板展开态，并在展开时清除未读 */
  toggleChatPanel: () => void;
}

/** 课件与教材切片的同步动作 */
export interface StageActions {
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
}

/** 工作台界面切片的同步动作 */
export interface WorkbenchUiActions {
  /** 设置窄屏会话抽屉展开态 */
  setCompactDrawerOpen: (open: boolean) => void;
  /** 设置设置弹窗是否打开 */
  setIsSettingsOpen: (open: boolean) => void;
  /** 设置设置弹窗当前分区 */
  setSettingsTab: (tab: SettingsTab) => void;
  /** 打开设置弹窗并定位到指定分区（默认模型配置） */
  openSettings: (tab?: SettingsTab) => void;
  /** 关闭设置弹窗 */
  closeSettings: () => void;
}

/** 统一复位会话运行时状态时的目标 */
export type ResetSessionRuntimeOptions =
  | {
      /** 复位到只读内置示例 */
      mode: 'demo';
      /** 复位后选中的内置示例 ID */
      demoId: DemoId;
    }
  | {
      /** 复位到无活动会话的个人实时会话就绪态 */
      mode: 'live-empty';
      /** 当前模型配置，用于生成空白实时会话引导语 */
      modelConfig: PublicModelConfig | null;
    };

/** 会话运行时统一复位动作 */
export interface ResetActions {
  /** 中止流并清空消息、活教材、课件、引用、自愈与桥接状态，按目标重建会话现场 */
  resetSessionRuntime: (options: ResetSessionRuntimeOptions) => void;
}

/** 工作台运行时 store 的同步动作集合（由领域切片动作组合） */
export interface WorkbenchSyncActions
  extends SessionViewActions, ChatActions, StageActions, WorkbenchUiActions, ResetActions {}

/** 工作台运行时 store 暴露的完整状态与同步动作 */
export interface WorkbenchStoreState extends WorkbenchDataState, WorkbenchSyncActions {}

/** 单个领域切片的状态创建器（可组合进工作台运行时 store） */
export type WorkbenchSliceCreator<Slice> = StateCreator<WorkbenchStoreState, [], [], Slice>;
