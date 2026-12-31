import {
  type BridgeSnapshot,
  type DemoId,
  type HealthResponse,
  HealthResponseSchema,
  type InteractiveLab,
  InteractiveLabSchema,
  type LearningSession,
  LearningSessionSchema,
  type LessonChangeCard,
  type LessonChangeKind,
  type LessonDocument,
  type LessonSelectionQuote,
  type LessonStageMode,
  type MilestoneKind,
  ModelConfigResponseSchema,
  type PublicModelConfig,
  type ResearchStepRecord,
  type SandboxEmitMilestoneMessage,
  type SandboxRuntimeErrorMessage,
  type SandboxSyncStateMessage,
  type SaveModelConfigInput,
  SessionDetailResponseSchema,
  type ThemeMode,
  type TurnToolCallRecord,
  type TutorSseEnvelope,
} from '@code-tutor/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useAuth } from '../auth/auth-context';
import {
  consumeSseResponse,
  readActiveTurnResume,
  writeActiveTurnResume,
} from '../chat/sse-client';
import { getDemoDefinition } from '../demos/registry';
import { PREBUILT_DEMO_MEMORY_GRAPH } from '../memory/demo-seed';
import { countDueReviewConcepts, subscribeMemoryGraphChanged } from '../memory/useMemoryGraph';
import {
  DEFAULT_CHAT_WIDTH_RATIO,
  DEFAULT_PANEL_LAYOUT,
  getPanelLayoutSnapshot,
  isCompactViewport,
  type PanelLayoutState,
  sanitizePanelLayout,
  subscribeCompactViewport,
  subscribePanelLayout,
  writeStoredPanelLayout,
} from './layout-storage';
import {
  applyThemeToDocument,
  readStoredThemePreference,
  readSystemTheme,
  resolveThemeMode,
  subscribeSystemTheme,
  subscribeThemePreference,
  type ThemePreference,
  writeStoredThemePreference,
} from './theme-storage';

/** 统一设置弹窗内部的一级分区标签 */
export type SettingsTab = 'model' | 'appearance' | 'status';

/** 当前激活会话的来源分类（内置只读示例或个人可写会话） */
export type ActiveSessionKind = 'demo' | 'live';

const MILESTONE_KIND_LABELS: Record<MilestoneKind, string> = {
  lab_complete: '实验通关',
  stuck: '卡壳求助',
  repeated_mistake: '错因诊断',
  checkpoint: '检查点',
};

/**
 * 将 TutorBridge 里程碑类型转换为面向学习者的短标签。
 * @param kind
 * @returns
 */
function formatMilestoneLabel(kind: MilestoneKind | null): string {
  return kind ? MILESTONE_KIND_LABELS[kind] : '事件';
}

/** 左侧私教对话流中的单条消息记录 */
export interface ChatMessage {
  /** 消息在当前会话中的唯一标识 */
  id: string;
  /** 消息角色：私教回复、学习者提问或课件里程碑点拨 */
  role: 'tutor' | 'user' | 'milestone';
  /** 消息顶部的语义标签（如“苏格拉底引导”“里程碑点拨”） */
  tag?: string;
  /** 展示给学习者的正文内容 */
  text: string;
  /** 模型流式思考过程文本（可选） */
  thinking?: string;
  /** 当前正在执行或已完成的工具状态摘要列表 */
  toolCalls?: Array<TurnToolCallRecord & { running?: boolean }>;
  /** 本回合自主联网调研轨迹记录列表 */
  researchSteps?: ResearchStepRecord[];
  /** 本回合产生的活教材或实验变更定位卡列表 */
  changeCards?: LessonChangeCard[];
  /** 发起本回合时附带的活教材划词引用上下文 */
  selectionQuote?: LessonSelectionQuote | null;
  /** 本回合关联或生成的交互课件 UUID */
  labId?: string | null;
  /** 是否处于流式输出或被手动中断态 */
  status?: 'streaming' | 'completed' | 'aborted' | 'error';
  /** 面向 UI 展示的相对时间标签 */
  timestamp: string;
}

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

interface WorkbenchContextValue {
  /** 当前实际生效的二态主题（用于 CSS Token 与沙箱 TutorBridge 同步） */
  theme: ThemeMode;
  /** 用户选择的三态主题偏好（跟随系统 / 浅色 / 深色） */
  themePreference: ThemePreference;
  /** 更新并持久化用户的三态主题偏好 */
  setThemePreference: (next: ThemePreference) => void;
  hasModelConfig: boolean;
  activeSessionKind: ActiveSessionKind;
  modelConfig: PublicModelConfig | null;
  saveModelConfig: (config: SaveModelConfigInput) => Promise<PublicModelConfig>;
  clearModelConfig: () => Promise<void>;
  activeDemo: DemoId;
  /** 内置示例激活态是否已由登录态或 URL 确认（避免刷新会话时默认示例被误标为激活） */
  isDemoViewConfirmed: boolean;
  selectDemoSession: (demo: DemoId) => void;
  stageMode: LessonStageMode;
  setStageMode: (mode: LessonStageMode) => void;
  lessonTocOpen: boolean;
  setLessonTocOpen: (open: boolean) => void;
  pendingScrollSectionId: string | null;
  requestScrollToSection: (sectionId: string) => void;
  clearScrollToSection: () => void;
  dueReviewCount: number;
  health: HealthResponse | null;
  healthError: string | null;
  healthLoading: boolean;
  isHealthDegraded: boolean;
  isResearchDegraded: boolean;
  refreshHealth: () => Promise<void>;
  sessions: LearningSession[];
  sessionsLoaded: boolean;
  sessionLoadError: 'not_found' | 'error' | null;
  activeSessionId: string | null;
  createNewSession: () => Promise<LearningSession | null>;
  startTargetedReviewSession: (input: {
    title: string;
    category?: string;
    notes?: string;
    evidenceSummary?: string;
  }) => Promise<boolean>;
  selectSession: (sessionId: string) => Promise<'ok' | 'not_found' | 'error'>;
  enterEmptyLiveState: () => void;
  suppressNextAutoRedirect: () => void;
  consumeSuppressAutoRedirect: () => boolean;
  renameSession: (sessionId: string, nextTitle: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<{ deletedActive: boolean }>;
  layout: PanelLayoutState;
  isCompact: boolean;
  compactDrawerOpen: boolean;
  setCompactDrawerOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleChatPanel: () => void;
  toggleStagePanel: () => void;
  openStagePanel: () => void;
  setChatWidthRatio: (ratio: number) => void;
  resetChatWidthRatio: () => void;
  canCollapseChat: boolean;
  canCollapseStage: boolean;
  hasUnreadChat: boolean;
  messages: ChatMessage[];
  appendMessage: (message: Omit<ChatMessage, 'id' | 'timestamp'>) => void;
  sendMessage: (text: string, options?: { selectionQuote?: LessonSelectionQuote }) => Promise<void>;
  distillMessageToLesson: (text: string) => Promise<void>;
  isStreaming: boolean;
  stopStreaming: () => Promise<void>;
  totalTokens: number;
  sessionLabs: InteractiveLab[];
  activeLab: InteractiveLab | null;
  sessionLesson: LessonDocument | null;
  recentLessonChange: {
    sectionIds: string[];
    changeKind: LessonChangeKind;
    summary: string;
  } | null;
  clearRecentLessonChange: () => void;
  pendingSelectionQuote: LessonSelectionQuote | null;
  setPendingSelectionQuote: (quote: LessonSelectionQuote | null) => void;
  selectLab: (labId: string | null) => void;
  lastAutoSwitchedLabId: string | null;
  clearAutoSwitchSignal: () => void;
  healing: LabHealingState;
  handleSandboxRuntimeError: (err: SandboxRuntimeErrorMessage) => Promise<void>;
  manualRetryLabHeal: () => Promise<void>;
  regeneratingLabId: string | null;
  regenerateLab: (labId: string) => Promise<void>;
  bridge: BridgeTelemetry;
  recordSyncState: (msg: SandboxSyncStateMessage) => void;
  recordMilestone: (msg: SandboxEmitMilestoneMessage) => void;
  isSettingsOpen: boolean;
  settingsTab: SettingsTab;
  openSettings: (tab?: SettingsTab) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  closeSettings: () => void;
}

/**
 * 根据当前选中的内置只读示例生成初始苏格拉底引导消息列表。
 * @param demoId 内置精品演示课件 ID
 * @returns
 */
function buildInitialMessages(demoId: DemoId): ChatMessage[] {
  const demo = getDemoDefinition(demoId);
  return [
    {
      id: `welcome-${demoId}`,
      role: 'tutor',
      tag: `苏格拉底引导 · ${demo.shortLabel}`,
      text: demo.initialTutorPrompt,
      timestamp: '刚刚',
    },
  ];
}

/**
 * 生成个人实时会话空白就绪态的引导消息。
 * @param config 当前已配置的模型信息
 * @param idSuffix 消息唯一后缀
 * @returns
 */
function buildLiveWelcomeMessages(config: PublicModelConfig, idSuffix: string): ChatMessage[] {
  return [
    {
      id: `live-welcome-${idSuffix}`,
      role: 'tutor',
      tag: `Pi 实时私教 · ${config.provider}/${config.model}`,
      text: '告诉我你想深入理解的算法、数据结构或系统原理，我会通过苏格拉底式提问引导你，并在需要时生成交互式课件。',
      timestamp: '刚刚',
    },
  ];
}

/**
 * 在只读内置示例会话中将沙箱里程碑事件转换为结构化苏格拉底引导回复。
 * @param demoId 当前选中的演示课件 ID
 * @param msg 沙箱上报的里程碑消息
 * @returns
 */
function buildDemoMilestoneReply(
  demoId: DemoId,
  msg: SandboxEmitMilestoneMessage,
): { tag: string; text: string } {
  const demo = getDemoDefinition(demoId);
  const customReply = demo.milestoneReplies[msg.kind];

  const metaByKind: Record<SandboxEmitMilestoneMessage['kind'], { tag: string; fallback: string }> =
    {
      stuck: {
        tag: '里程碑点拨 · 卡壳求助',
        fallback: `我看到你在实验中发起了求助：「${msg.summary}」。先别急着看结论——试着对比当前画布状态里的关键变量，想想如果只改动其中一个条件，下一步会发生什么变化？`,
      },
      repeated_mistake: {
        tag: '里程碑点拨 · 错因诊断',
        fallback: `注意到这里连续出现了偏差：「${msg.summary}」。让我们放慢节奏，回到这一步的前置不变量重新检查一次。`,
      },
      lab_complete: {
        tag: '里程碑复盘 · 实验通关',
        fallback: `已完成「${msg.summary}」。可以试着改变初始参数再推演一轮，用自己的话总结刚才观察到的核心规律。`,
      },
      checkpoint: {
        tag: '里程碑记录 · 检查点',
        fallback: `已记录关键实验节点：「${msg.summary}」。欢迎继续探索。`,
      },
    };

  const meta = metaByKind[msg.kind];
  return { tag: meta.tag, text: customReply ?? meta.fallback };
}

const INITIAL_BRIDGE: BridgeTelemetry = {
  syncCount: 0,
  milestoneCount: 0,
  lastReason: 'idle',
  snapshot: null,
};

const INITIAL_HEALING: LabHealingState = {
  status: 'idle',
  attempt: 0,
  maxAttempts: 2,
  circuitBroken: false,
  message: '',
  lastRuntimeError: null,
};

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

async function fetchHealthStatus(): Promise<{
  health: HealthResponse | null;
  error: string | null;
}> {
  try {
    const response = await fetch('/api/health', {
      headers: { Accept: 'application/json' },
    });
    const json: unknown = await response.json();
    const parsed = HealthResponseSchema.safeParse(json);
    if (parsed.success) {
      return { health: parsed.data, error: null };
    }
    return { health: null, error: '健康检查响应格式异常' };
  } catch (err) {
    return {
      health: null,
      error: err instanceof Error ? err.message : '无法连接后端服务',
    };
  }
}

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const themePreference = useSyncExternalStore<ThemePreference>(
    subscribeThemePreference,
    readStoredThemePreference,
    () => 'system',
  );
  // 仅在偏好为「跟随系统」时订阅 prefers-color-scheme 变化，切换手动主题时立即清理监听
  const subscribeActiveSystemTheme = useCallback(
    (listener: () => void) =>
      themePreference === 'system' ? subscribeSystemTheme(listener) : () => {},
    [themePreference],
  );
  const systemTheme = useSyncExternalStore<ThemeMode>(
    subscribeActiveSystemTheme,
    readSystemTheme,
    () => 'dark',
  );
  const theme = resolveThemeMode(themePreference, systemTheme);
  const isCompact = useSyncExternalStore<boolean>(
    subscribeCompactViewport,
    isCompactViewport,
    () => false,
  );
  const { user, authReady } = useAuth();
  const [compactDrawerOpen, setCompactDrawerOpen] = useState<boolean>(false);
  const [modelConfig, setModelConfig] = useState<PublicModelConfig | null>(null);
  const [activeSessionKind, setActiveSessionKind] = useState<ActiveSessionKind>('demo');
  const [activeDemo, setActiveDemoState] = useState<DemoId>('dijkstra');
  const [isDemoViewConfirmed, setIsDemoViewConfirmed] = useState<boolean>(false);
  const [stageMode, setStageModeState] = useState<LessonStageMode>('reading');
  const [lessonTocOpen, setLessonTocOpen] = useState<boolean>(false);
  const [pendingScrollSectionId, setPendingScrollSectionId] = useState<string | null>(null);
  const [dueReviewCount, setDueReviewCount] = useState<number>(() =>
    countDueReviewConcepts(PREBUILT_DEMO_MEMORY_GRAPH.nodes),
  );
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(true);
  const [sessions, setSessions] = useState<LearningSession[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState<boolean>(false);
  const [sessionLoadError, setSessionLoadError] = useState<'not_found' | 'error' | null>(null);
  const suppressAutoRedirectRef = useRef<boolean>(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const layout = useSyncExternalStore<PanelLayoutState>(
    subscribePanelLayout,
    getPanelLayoutSnapshot,
    () => DEFAULT_PANEL_LAYOUT,
  );
  const [hasUnreadChat, setHasUnreadChat] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => buildInitialMessages('dijkstra'));
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [totalTokens, setTotalTokens] = useState<number>(0);
  const [sessionLabs, setSessionLabs] = useState<InteractiveLab[]>([]);
  const [activeLabId, setActiveLabId] = useState<string | null>(null);
  const [sessionLesson, setSessionLesson] = useState<LessonDocument | null>(null);
  const [recentLessonChange, setRecentLessonChange] = useState<{
    sectionIds: string[];
    changeKind: LessonChangeKind;
    summary: string;
  } | null>(null);
  const [pendingSelectionQuote, setPendingSelectionQuoteState] =
    useState<LessonSelectionQuote | null>(null);
  const [lastAutoSwitchedLabId, setLastAutoSwitchedLabId] = useState<string | null>(null);
  const [healing, setHealing] = useState<LabHealingState>(INITIAL_HEALING);
  const [regeneratingLabId, setRegeneratingLabId] = useState<string | null>(null);
  const [bridge, setBridge] = useState<BridgeTelemetry>(INITIAL_BRIDGE);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('model');

  const activeTurnIdRef = useRef<string | null>(null);
  const streamingSessionIdRef = useRef<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const healInFlightRef = useRef<boolean>(false);
  const autoHealAttemptsForLabRef = useRef<Map<string, number>>(new Map());
  const placeholderLabIdsRef = useRef<Set<string>>(new Set());
  const chatOpenRef = useRef<boolean>(DEFAULT_PANEL_LAYOUT.chatOpen);
  const sessionsRef = useRef<LearningSession[]>([]);
  const sessionLabsRef = useRef<InteractiveLab[]>([]);
  const activeViewRef = useRef<{ kind: ActiveSessionKind; sessionId: string | null }>({
    kind: 'demo',
    sessionId: null,
  });

  useEffect(() => {
    chatOpenRef.current = layout.chatOpen;
  }, [layout.chatOpen]);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    sessionLabsRef.current = sessionLabs;
  }, [sessionLabs]);

  useEffect(() => {
    activeViewRef.current = { kind: activeSessionKind, sessionId: activeSessionId };
  }, [activeSessionId, activeSessionKind]);

  const cleanupLocalStream = useCallback(() => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    activeTurnIdRef.current = null;
    streamingSessionIdRef.current = null;
    writeActiveTurnResume(null);
    setIsStreaming(false);
  }, []);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const updateLayout = useCallback((updater: (prev: PanelLayoutState) => PanelLayoutState) => {
    const current = getPanelLayoutSnapshot();
    const next = sanitizePanelLayout(updater(current), false);
    writeStoredPanelLayout(next);
  }, []);

  const toggleSidebar = useCallback(() => {
    updateLayout((prev) => ({ ...prev, sidebarOpen: !prev.sidebarOpen }));
  }, [updateLayout]);

  const setSidebarOpen = useCallback(
    (open: boolean) => {
      updateLayout((prev) => (prev.sidebarOpen === open ? prev : { ...prev, sidebarOpen: open }));
    },
    [updateLayout],
  );

  const toggleChatPanel = useCallback(() => {
    updateLayout((prev) => {
      if (prev.chatOpen && !prev.stageOpen) return prev;
      const nextChatOpen = !prev.chatOpen;
      if (nextChatOpen) {
        setHasUnreadChat(false);
      }
      return { ...prev, chatOpen: nextChatOpen };
    });
  }, [updateLayout]);

  const toggleStagePanel = useCallback(() => {
    updateLayout((prev) => {
      if (prev.stageOpen && !prev.chatOpen) return prev;
      return { ...prev, stageOpen: !prev.stageOpen };
    });
  }, [updateLayout]);

  const openStagePanel = useCallback(() => {
    updateLayout((prev) => (prev.stageOpen ? prev : { ...prev, stageOpen: true }));
  }, [updateLayout]);

  const setChatWidthRatio = useCallback(
    (ratio: number) => {
      updateLayout((prev) => ({ ...prev, chatWidthRatio: ratio }));
    },
    [updateLayout],
  );

  const resetChatWidthRatio = useCallback(() => {
    updateLayout((prev) => ({ ...prev, chatWidthRatio: DEFAULT_CHAT_WIDTH_RATIO }));
  }, [updateLayout]);

  const setThemePreference = useCallback((next: ThemePreference) => {
    writeStoredThemePreference(next);
  }, []);

  const refreshHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    const result = await fetchHealthStatus();
    setHealth(result.health);
    setHealthError(result.error);
    setHealthLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchHealthStatus().then((result) => {
      if (!active) return;
      setHealth(result.health);
      setHealthError(result.error);
      setHealthLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // 初始化并实时同步左侧全局「记忆图谱」导航入口的到期复习角标
  useEffect(() => {
    let active = true;
    void fetch('/api/memory/graph', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: unknown) => {
        if (!active || !json || typeof json !== 'object') return;
        const nodes = (json as { nodes?: unknown }).nodes;
        if (Array.isArray(nodes)) {
          setDueReviewCount(
            countDueReviewConcepts(nodes as typeof PREBUILT_DEMO_MEMORY_GRAPH.nodes),
          );
        }
      })
      .catch(() => {
        // 离线免 Key 模式保留预置种子角标
      });
    const unsubscribe = subscribeMemoryGraphChanged((nodes) => {
      setDueReviewCount(countDueReviewConcepts(nodes));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const refreshSessionsList = useCallback(async (): Promise<LearningSession[]> => {
    try {
      const res = await fetch('/api/sessions');
      if (!res.ok) return sessionsRef.current;
      const body = (await res.json()) as { sessions: unknown[] };
      const list = body.sessions.map((item) => LearningSessionSchema.parse(item));
      setSessions(list);
      return list;
    } catch {
      return sessionsRef.current;
    }
  }, []);

  const loadSessionDetail = useCallback(
    async (sessionId: string): Promise<'ok' | 'not_found' | 'error'> => {
      const res = await fetch(`/api/sessions/${sessionId}`, { credentials: 'include' });
      if (!res.ok) {
        if (res.status === 404) {
          setSessionLoadError('not_found');
          setActiveSessionId(null);
          return 'not_found';
        }
        setSessionLoadError('error');
        return 'error';
      }
      setSessionLoadError(null);
      const detail = SessionDetailResponseSchema.parse(await res.json());
      setActiveSessionKind('live');
      setActiveSessionId(detail.session.id);
      setSessionLabs(detail.labs);
      setSessionLesson(detail.lesson ?? null);
      setRecentLessonChange(null);
      setPendingSelectionQuoteState(null);
      const nextLabId = detail.session.activeLabId ?? detail.labs[0]?.id ?? null;
      setActiveLabId(nextLabId);
      setStageModeState(detail.lesson ? 'reading' : nextLabId ? 'lab' : 'reading');
      setHealing(INITIAL_HEALING);
      setBridge(INITIAL_BRIDGE);

      const mappedMessages: ChatMessage[] = detail.turns.map((turn) => ({
        id: turn.id,
        role: turn.role === 'assistant' ? 'tutor' : turn.role,
        tag:
          turn.role === 'milestone'
            ? `里程碑唤醒 · ${formatMilestoneLabel(turn.milestoneKind)}`
            : turn.role === 'assistant'
              ? turn.status === 'aborted'
                ? 'Pi 私教 · 已中止'
                : 'Pi 私教'
              : undefined,
        text: turn.content,
        thinking: turn.thinking || undefined,
        toolCalls: turn.toolCalls,
        researchSteps: turn.researchSteps ?? [],
        changeCards: turn.changeCards ?? [],
        selectionQuote: turn.selectionQuote ?? null,
        labId: turn.labId,
        status: turn.status,
        timestamp: new Date(turn.createdAt).toLocaleTimeString('zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      }));

      setMessages(
        mappedMessages.length > 0
          ? mappedMessages
          : [
              {
                id: `live-welcome-${detail.session.id}`,
                role: 'tutor',
                tag: 'Pi 实时私教已就绪',
                text: '告诉我你想深入理解的算法、数据结构或系统原理，我会通过苏格拉底式提问引导你，并在需要时生成交互式课件。',
                timestamp: '刚刚',
              },
            ],
      );
      return 'ok';
    },
    [],
  );

  const ensureLiveSession = useCallback(
    async (cfg: PublicModelConfig): Promise<string> => {
      if (activeSessionId) return activeSessionId;
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '新学习会话',
          modelProvider: cfg.provider,
          modelName: cfg.model,
        }),
      });
      if (!res.ok) throw new Error('创建学习会话失败');
      const created = LearningSessionSchema.parse(await res.json());
      setSessions((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setActiveSessionKind('live');
      setActiveSessionId(created.id);
      return created.id;
    },
    [activeSessionId],
  );

  const handleSseEnvelope = useCallback(
    (assistantMsgId: string, envelope: TutorSseEnvelope) => {
      const { payload } = envelope;
      const isViewingTargetSession =
        activeViewRef.current.kind === 'live' &&
        activeViewRef.current.sessionId === envelope.sessionId;

      if (payload.type === 'turn_started') {
        activeTurnIdRef.current = payload.turnId;
        writeActiveTurnResume({
          turnId: payload.turnId,
          sessionId: payload.sessionId,
          lastEventId: envelope.id,
        });
        return;
      }

      if (activeTurnIdRef.current) {
        writeActiveTurnResume({
          turnId: activeTurnIdRef.current,
          sessionId: envelope.sessionId,
          lastEventId: envelope.id,
        });
      }

      if (!isViewingTargetSession) {
        if (
          payload.type === 'turn_completed' ||
          payload.type === 'turn_aborted' ||
          payload.type === 'error'
        ) {
          writeActiveTurnResume(null);
          activeTurnIdRef.current = null;
          streamingSessionIdRef.current = null;
          setIsStreaming(false);
        }
        return;
      }

      if (payload.type === 'thinking_delta') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, thinking: `${m.thinking ?? ''}${payload.delta}` } : m,
          ),
        );
      } else if (payload.type === 'text_delta') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, text: `${m.text}${payload.delta}` } : m,
          ),
        );
      } else if (payload.type === 'tool_start') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  toolCalls: [
                    ...(m.toolCalls ?? []),
                    {
                      toolCallId: payload.toolCallId,
                      toolName: payload.toolName,
                      summary: payload.label,
                      isError: false,
                      running: true,
                    },
                  ],
                }
              : m,
          ),
        );
      } else if (payload.type === 'tool_end') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  toolCalls: (m.toolCalls ?? []).map((tc) =>
                    tc.toolCallId === payload.toolCallId
                      ? {
                          ...tc,
                          summary: payload.summary,
                          isError: payload.isError,
                          running: false,
                        }
                      : tc,
                  ),
                }
              : m,
          ),
        );
      } else if (payload.type === 'research_step') {
        const nextStep = payload.step;
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantMsgId) return m;
            const currentSteps = m.researchSteps ?? [];
            const exists = currentSteps.some((s) => s.stepId === nextStep.stepId);
            const updatedSteps = exists
              ? currentSteps.map((s) => (s.stepId === nextStep.stepId ? nextStep : s))
              : [...currentSteps, nextStep];
            return { ...m, researchSteps: updatedSteps };
          }),
        );
      } else if (payload.type === 'lesson_stream_delta') {
        const d = payload.delta;
        openStagePanel();
        setStageModeState((prev) => (prev === 'lab' ? 'reading' : prev));
        setSessionLesson((prev) => {
          const base: LessonDocument = prev ?? {
            id: `streaming-${envelope.sessionId}`,
            sessionId: envelope.sessionId,
            title: d.title ?? '正在生成活教材...',
            subtitle: d.subtitle,
            discipline: d.discipline,
            sections: [],
            citations: [],
            status: 'streaming',
            updatedAt: envelope.timestamp,
          };
          const nextSections = [...base.sections];
          if (d.sectionId && d.markdownDelta !== undefined) {
            const idx = nextSections.findIndex((s) => s.sectionId === d.sectionId);
            if (idx >= 0) {
              const existing = nextSections[idx]!;
              nextSections[idx] = {
                ...existing,
                title: d.sectionTitle ?? existing.title,
                markdown: `${existing.markdown}${d.markdownDelta}`,
              };
            } else {
              nextSections.push({
                sectionId: d.sectionId,
                title: d.sectionTitle ?? d.sectionId,
                level: 2,
                markdown: d.markdownDelta,
              });
            }
          }
          return {
            ...base,
            title: d.title ?? base.title,
            subtitle: d.subtitle ?? base.subtitle,
            discipline: d.discipline ?? base.discipline,
            sections: nextSections,
            status: d.status ?? 'streaming',
            updatedAt: envelope.timestamp,
          };
        });
      } else if (payload.type === 'lesson_updated') {
        setSessionLesson(payload.lesson);
        setRecentLessonChange({
          sectionIds: payload.affectedSectionIds,
          changeKind: payload.changeKind,
          summary: payload.summary,
        });
        openStagePanel();
        setStageModeState((prev) => (prev === 'lab' ? 'reading' : prev));
      } else if (payload.type === 'lesson_change_card') {
        const card = payload.card;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  changeCards: [
                    ...(m.changeCards ?? []).filter((c) => c.cardId !== card.cardId),
                    card,
                  ],
                }
              : m,
          ),
        );
      } else if (payload.type === 'lab_placeholder_created') {
        const placeholder = payload.lab;
        placeholderLabIdsRef.current.add(placeholder.id);
        setSessionLabs((prev) => [
          placeholder,
          ...prev.filter((item) => item.id !== placeholder.id),
        ]);
        setActiveLabId(placeholder.id);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, labId: placeholder.id } : m)),
        );
      } else if (payload.type === 'lab_generated') {
        const lab = payload.lab;
        const replacedPlaceholder = placeholderLabIdsRef.current.delete(lab.id);
        setSessionLabs((prev) => [lab, ...prev.filter((item) => item.id !== lab.id)]);
        setActiveLabId(lab.id);
        if (!replacedPlaceholder) {
          // 传统直接调用 generate_interactive_lab（非活教材占位）时自动切入实验舞台
          setLastAutoSwitchedLabId(lab.id);
          setStageModeState('lab');
          openStagePanel();
        }
        setHealing(INITIAL_HEALING);
        autoHealAttemptsForLabRef.current.delete(lab.id);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, labId: lab.id } : m)),
        );
      } else if (payload.type === 'lab_updated') {
        const updatedLab = payload.lab;
        setSessionLabs((prev) => [updatedLab, ...prev.filter((item) => item.id !== updatedLab.id)]);
        setActiveLabId(updatedLab.id);
        setHealing(INITIAL_HEALING);
        autoHealAttemptsForLabRef.current.delete(updatedLab.id);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, labId: updatedLab.id } : m)),
        );
      } else if (payload.type === 'lab_healing_status') {
        setSessionLabs((prev) =>
          prev.map((item) =>
            item.id === payload.labId
              ? {
                  ...item,
                  status:
                    payload.status === 'healed'
                      ? 'ready'
                      : payload.status === 'healing'
                        ? 'healing'
                        : 'failed',
                  // attempt === 0 表示后台首次生成即校验失败，清空残次 HTML 阻止渲染进沙箱
                  html: payload.status === 'failed' && payload.attempt === 0 ? '' : item.html,
                  lastError:
                    payload.status === 'failed' ? (payload.message ?? item.lastError) : null,
                }
              : item,
          ),
        );
      } else if (payload.type === 'usage') {
        setTotalTokens((prev) => prev + payload.inputTokens + payload.outputTokens);
      } else if (payload.type === 'turn_completed') {
        writeActiveTurnResume(null);
        activeTurnIdRef.current = null;
        streamingSessionIdRef.current = null;
        setIsStreaming(false);
        if (!chatOpenRef.current) {
          setHasUnreadChat(true);
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  text: payload.text || m.text,
                  thinking: payload.thinking || m.thinking,
                  labId: payload.labId ?? m.labId,
                  status: 'completed',
                }
              : m,
          ),
        );
      } else if (payload.type === 'turn_aborted') {
        writeActiveTurnResume(null);
        activeTurnIdRef.current = null;
        streamingSessionIdRef.current = null;
        setIsStreaming(false);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  tag: 'Pi 私教 · 已中止',
                  text: payload.partialText || m.text || '（已手动中止本次回复）',
                  status: 'aborted',
                }
              : m,
          ),
        );
      } else if (payload.type === 'error') {
        writeActiveTurnResume(null);
        activeTurnIdRef.current = null;
        streamingSessionIdRef.current = null;
        setIsStreaming(false);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  tag: 'Pi 私教 · 异常',
                  text: m.text
                    ? `${m.text}\n\n[错误] ${payload.message}`
                    : `[错误] ${payload.message}`,
                  status: 'error',
                }
              : m,
          ),
        );
      }
    },
    [openStagePanel],
  );

  // 客户端初始化与登录态同步：仅从服务端拉取脱敏模型配置，登出时立即清空内存态
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      let cancelled = false;
      void Promise.resolve().then(() => {
        if (cancelled) return;
        cleanupLocalStream();
        setModelConfig(null);
        setSessions([]);
        setSessionsLoaded(false);
        setSessionLoadError(null);
        // 未登录且不在会话路由时，默认内置示例才是真实的当前视图；会话路由则等待登录回跳
        setIsDemoViewConfirmed(!window.location.pathname.startsWith('/sessions/'));
        setActiveSessionId(null);
        setSessionLabs([]);
        setActiveLabId(null);
        setSessionLesson(null);
        if (activeViewRef.current.kind === 'live') {
          setActiveSessionKind('demo');
          setActiveDemoState('dijkstra');
          setHealing(INITIAL_HEALING);
          setBridge(INITIAL_BRIDGE);
          setMessages(buildInitialMessages('dijkstra'));
        }
      });
      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    void (async () => {
      // 显式携带 ?demo= 时保留示例激活态；否则在会话定位完成前不要误高亮默认示例
      setIsDemoViewConfirmed(new URLSearchParams(window.location.search).has('demo'));
      try {
        const configRes = await fetch('/api/model-config', { credentials: 'include' });
        if (cancelled) return;
        let remoteConfig: PublicModelConfig | null = null;
        if (configRes.ok) {
          const parsed = ModelConfigResponseSchema.safeParse(await configRes.json());
          if (parsed.success && parsed.data.configured) {
            remoteConfig = parsed.data.config;
          }
        }
        if (cancelled) return;
        setModelConfig(remoteConfig);

        const res = await fetch('/api/sessions', { credentials: 'include' });
        if (!res.ok || cancelled) {
          if (!cancelled) setSessionsLoaded(true);
          return;
        }
        const body = (await res.json()) as { sessions: unknown[] };
        const list = body.sessions.map((item) => LearningSessionSchema.parse(item));
        if (cancelled) return;
        setSessions(list);
        setSessionsLoaded(true);
        const resume = readActiveTurnResume();
        if (resume && list.some((s) => s.id === resume.sessionId)) {
          await loadSessionDetail(resume.sessionId);
        } else if (resume) {
          writeActiveTurnResume(null);
        }

        if (resume && !cancelled) {
          const assistantMsgId = `resume-${resume.turnId}`;
          setIsStreaming(true);
          activeTurnIdRef.current = resume.turnId;
          streamingSessionIdRef.current = resume.sessionId;
          setMessages((prev) => {
            if (prev.some((m) => m.id === resume.turnId)) return prev;
            return [
              ...prev,
              {
                id: assistantMsgId,
                role: 'tutor',
                tag: 'Pi 私教 · 断线重放中',
                text: '',
                status: 'streaming',
                timestamp: '恢复中',
              },
            ];
          });

          const headers: Record<string, string> = {};
          if (resume.lastEventId) {
            headers['Last-Event-ID'] = resume.lastEventId;
          }
          const streamRes = await fetch(`/api/turns/${resume.turnId}/stream`, { headers });
          if (streamRes.ok) {
            await consumeSseResponse(streamRes, (env) => handleSseEnvelope(assistantMsgId, env));
          }
          writeActiveTurnResume(null);
          setIsStreaming(false);
        }
      } catch {
        // Offline backend in isolated tests; leave ready state cleanly.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, cleanupLocalStream, handleSseEnvelope, loadSessionDetail, user]);

  const createNewSession = useCallback(async (): Promise<LearningSession | null> => {
    if (!modelConfig) {
      setSettingsTab('model');
      setIsSettingsOpen(true);
      return null;
    }
    const res = await fetch('/api/sessions', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '新学习会话',
        modelProvider: modelConfig.provider,
        modelName: modelConfig.model,
      }),
    });
    if (!res.ok) return null;
    const created = LearningSessionSchema.parse(await res.json());
    setSessionLoadError(null);
    setSessions((prev) => [created, ...prev]);
    setActiveSessionKind('live');
    setActiveSessionId(created.id);
    setSessionLabs([]);
    setActiveLabId(null);
    setSessionLesson(null);
    setRecentLessonChange(null);
    setPendingSelectionQuoteState(null);
    setStageModeState('reading');
    setHealing(INITIAL_HEALING);
    setBridge(INITIAL_BRIDGE);
    setMessages(buildLiveWelcomeMessages(modelConfig, created.id));
    return created;
  }, [modelConfig]);

  const selectSession = useCallback(
    async (sessionId: string): Promise<'ok' | 'not_found' | 'error'> => {
      return loadSessionDetail(sessionId);
    },
    [loadSessionDetail],
  );

  const suppressNextAutoRedirect = useCallback(() => {
    suppressAutoRedirectRef.current = true;
  }, []);

  const consumeSuppressAutoRedirect = useCallback(() => {
    const val = suppressAutoRedirectRef.current;
    suppressAutoRedirectRef.current = false;
    return val;
  }, []);

  const enterEmptyLiveState = useCallback(() => {
    setSessionLoadError(null);
    setActiveSessionKind('live');
    setActiveSessionId(null);
    setSessionLabs([]);
    setActiveLabId(null);
    setSessionLesson(null);
    setRecentLessonChange(null);
    setPendingSelectionQuoteState(null);
    setStageModeState('reading');
    setHealing(INITIAL_HEALING);
    setBridge(INITIAL_BRIDGE);
    setMessages(
      modelConfig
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
    );
  }, [modelConfig]);

  const renameSession = useCallback(async (sessionId: string, nextTitle: string) => {
    const trimmed = nextTitle.trim();
    if (!trimmed) return;

    const res = await fetch(`/api/sessions/${sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: trimmed }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errJson.message || '重命名会话失败');
    }
    const updated = LearningSessionSchema.parse(await res.json());
    setSessions((prev) =>
      prev
        .map((item) => (item.id === updated.id ? updated : item))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    );
  }, []);

  const deleteSession = useCallback(
    async (sessionId: string): Promise<{ deletedActive: boolean }> => {
      const deletingActiveLive =
        activeViewRef.current.kind === 'live' && activeViewRef.current.sessionId === sessionId;

      if (streamingSessionIdRef.current === sessionId) {
        cleanupLocalStream();
      }

      const res = await fetch(`/api/sessions/${sessionId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errJson.message || '删除学习会话失败');
      }

      const remaining = sessionsRef.current.filter((item) => item.id !== sessionId);
      setSessions(remaining);

      if (!deletingActiveLive) {
        return { deletedActive: false };
      }

      // 删除当前激活会话后一律标记抑制自动重定向，由调用方导航回 /
      suppressAutoRedirectRef.current = true;
      enterEmptyLiveState();
      return { deletedActive: true };
    },
    [cleanupLocalStream, enterEmptyLiveState],
  );

  const saveModelConfig = useCallback(
    async (input: SaveModelConfigInput): Promise<PublicModelConfig> => {
      const saveRes = await fetch('/api/model-config', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!saveRes.ok) {
        const errBody = (await saveRes.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errBody?.message ?? '保存模型配置失败');
      }
      const parsed = ModelConfigResponseSchema.parse(await saveRes.json());
      if (!parsed.configured) {
        throw new Error('保存模型配置失败');
      }
      const saved = parsed.config;
      setModelConfig(saved);
      setActiveSessionKind('live');

      try {
        const listRes = await fetch('/api/sessions', { credentials: 'include' });
        if (listRes.ok) {
          const body = (await listRes.json()) as { sessions: unknown[] };
          const list = body.sessions.map((item) => LearningSessionSchema.parse(item));
          setSessions(list);
          if (list[0]) {
            await loadSessionDetail(list[0].id);
            return saved;
          }
        }
        const createRes = await fetch('/api/sessions', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: '新学习会话',
            modelProvider: saved.provider,
            modelName: saved.model,
          }),
        });
        if (createRes.ok) {
          const created = LearningSessionSchema.parse(await createRes.json());
          setSessions([created]);
          setActiveSessionId(created.id);
        }
      } catch {
        // Fallback cleanly if session endpoints are unavailable.
      }

      setSessionLabs([]);
      setActiveLabId(null);
      setHealing(INITIAL_HEALING);
      setBridge(INITIAL_BRIDGE);
      setMessages(buildLiveWelcomeMessages(saved, `${Date.now()}`));
      return saved;
    },
    [loadSessionDetail],
  );

  const selectDemoSession = useCallback((nextDemo: DemoId) => {
    setActiveSessionKind('demo');
    setActiveDemoState(nextDemo);
    setIsDemoViewConfirmed(true);
    setActiveLabId(null);
    setStageModeState('reading');
    setLessonTocOpen(false);
    setPendingScrollSectionId(null);
    setHealing(INITIAL_HEALING);
    setBridge(INITIAL_BRIDGE);
    setMessages(buildInitialMessages(nextDemo));
  }, []);

  const setStageMode = useCallback(
    (mode: LessonStageMode) => {
      setStageModeState(mode);
      if (mode !== 'reading') {
        setLessonTocOpen(false);
        openStagePanel();
      }
    },
    [openStagePanel],
  );

  const requestScrollToSection = useCallback(
    (sectionId: string) => {
      setPendingScrollSectionId(sectionId);
      setStageModeState((prev) => (prev === 'lab' ? 'reading' : prev));
      openStagePanel();
    },
    [openStagePanel],
  );

  const clearScrollToSection = useCallback(() => {
    setPendingScrollSectionId(null);
  }, []);

  const clearModelConfig = useCallback(async () => {
    await fetch('/api/model-config', {
      method: 'DELETE',
      credentials: 'include',
    }).catch(() => {
      // 网络失败仍清空本地内存态，避免界面卡在已配置状态
    });
    cleanupLocalStream();
    setModelConfig(null);
    setSessions([]);
    setActiveSessionId(null);
    setSessionLabs([]);
    setActiveLabId(null);
    setSessionLesson(null);

    if (activeViewRef.current.kind === 'live') {
      setActiveSessionKind('demo');
      setActiveDemoState('dijkstra');
      setIsDemoViewConfirmed(true);
      setHealing(INITIAL_HEALING);
      setBridge(INITIAL_BRIDGE);
      setMessages(buildInitialMessages('dijkstra'));
    }
  }, [cleanupLocalStream]);

  const appendMessage = useCallback((msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
    setMessages((prev) => [
      ...prev,
      {
        ...msg,
        id: `msg-${Date.now()}-${prev.length}`,
        timestamp: '刚刚',
      },
    ]);
  }, []);

  const runLiveTurn = useCallback(
    async (options: {
      userDisplayText: string;
      message?: string;
      milestone?: SandboxEmitMilestoneMessage;
      selectionQuote?: LessonSelectionQuote;
      sessionIdOverride?: string;
    }) => {
      if (!modelConfig) return;
      const sessionId = options.sessionIdOverride ?? (await ensureLiveSession(modelConfig));
      activeViewRef.current = { kind: 'live', sessionId };
      const existingSession = sessionsRef.current.find((s) => s.id === sessionId);
      const shouldSyncTitle =
        !options.sessionIdOverride && (!existingSession || existingSession.title === '新学习会话');

      const userMsgId = `u-${Date.now()}`;
      const assistantMsgId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: options.milestone ? 'milestone' : 'user',
          tag: options.milestone
            ? `里程碑唤醒 · ${formatMilestoneLabel(options.milestone.kind)}`
            : undefined,
          text: options.userDisplayText,
          selectionQuote: options.selectionQuote ?? null,
          timestamp: '刚刚',
        },
        {
          id: assistantMsgId,
          role: 'tutor',
          tag: `Pi 私教 · ${modelConfig.model}`,
          text: '',
          status: 'streaming',
          timestamp: '刚刚',
        },
      ]);

      const controller = new AbortController();
      streamAbortRef.current = controller;
      streamingSessionIdRef.current = sessionId;
      setIsStreaming(true);

      try {
        const currentActiveLab = sessionLabsRef.current.find((l) => l.id === activeLabId);
        const response = await fetch(`/api/sessions/${sessionId}/turns`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            ...(options.message ? { message: options.message } : {}),
            ...(bridge.snapshot ? { snapshot: bridge.snapshot } : {}),
            ...(activeLabId ? { labId: activeLabId } : {}),
            ...(currentActiveLab?.sectionId ? { sectionId: currentActiveLab.sectionId } : {}),
            ...(options.selectionQuote ? { selectionQuote: options.selectionQuote } : {}),
            ...(options.milestone
              ? {
                  milestone: {
                    kind: options.milestone.kind,
                    summary: options.milestone.summary,
                    snapshot: options.milestone.snapshot ?? bridge.snapshot ?? undefined,
                  },
                }
              : {}),
          }),
          signal: controller.signal,
        });

        const headerTurnId = response.headers.get('x-turn-id');
        if (headerTurnId) {
          activeTurnIdRef.current = headerTurnId;
          writeActiveTurnResume({
            turnId: headerTurnId,
            sessionId,
            lastEventId: null,
          });
        }

        if (!response.ok) {
          const errJson = (await response.json().catch(() => ({}))) as {
            code?: string;
            message?: string;
          };
          if (response.status === 400 && errJson.code === 'MODEL_CONFIG_REQUIRED') {
            setSettingsTab('model');
            setIsSettingsOpen(true);
          }
          throw new Error(errJson.message || `请求失败（HTTP ${response.status}）`);
        }

        if (shouldSyncTitle) {
          void refreshSessionsList();
        }

        await consumeSseResponse(
          response,
          (env) => handleSseEnvelope(assistantMsgId, env),
          controller.signal,
        );
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          const msg = err instanceof Error ? err.message : '流式连接中断';
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, tag: 'Pi 私教 · 异常', text: `[错误] ${msg}`, status: 'error' }
                : m,
            ),
          );
        }
      } finally {
        streamAbortRef.current = null;
        streamingSessionIdRef.current = null;
        setIsStreaming(false);
        writeActiveTurnResume(null);
      }
    },
    [
      activeLabId,
      bridge.snapshot,
      ensureLiveSession,
      handleSseEnvelope,
      modelConfig,
      refreshSessionsList,
    ],
  );

  const setPendingSelectionQuote = useCallback(
    (quote: LessonSelectionQuote | null) => {
      setPendingSelectionQuoteState(quote);
      if (quote && !chatOpenRef.current) {
        updateLayout((prev) => ({ ...prev, chatOpen: true }));
        setHasUnreadChat(false);
      }
    },
    [updateLayout],
  );

  const clearRecentLessonChange = useCallback(() => {
    setRecentLessonChange(null);
  }, []);

  const sendMessage = useCallback(
    async (text: string, options?: { selectionQuote?: LessonSelectionQuote }) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (activeSessionKind !== 'live' || !modelConfig) return;
      const quote = options?.selectionQuote ?? pendingSelectionQuote ?? undefined;
      setPendingSelectionQuoteState(null);
      await runLiveTurn({ userDisplayText: trimmed, message: trimmed, selectionQuote: quote });
    },
    [activeSessionKind, modelConfig, pendingSelectionQuote, runLiveTurn],
  );

  const distillMessageToLesson = useCallback(
    async (text: string) => {
      const excerpt = text.trim().slice(0, 600);
      if (!excerpt || activeSessionKind !== 'live' || !modelConfig) return;
      await runLiveTurn({
        userDisplayText: `请将刚才这条洞察沉淀到右侧活教材的合适章节：${excerpt.slice(0, 80)}${excerpt.length > 80 ? '…' : ''}`,
        message: `请调用 patch_living_textbook 将以下对话洞察整理并局部沉淀到右侧活教材最合适的章节（保留未改动章节）：\n\n${excerpt}`,
      });
    },
    [activeSessionKind, modelConfig, runLiveTurn],
  );

  const startTargetedReviewSession = useCallback(
    async (input: {
      title: string;
      category?: string;
      notes?: string;
      evidenceSummary?: string;
    }): Promise<boolean> => {
      if (!modelConfig) {
        setSettingsTab('model');
        setIsSettingsOpen(true);
        return false;
      }

      const sessionTitle = `复习：${input.title}`.slice(0, 120);
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: sessionTitle,
          modelProvider: modelConfig.provider,
          modelName: modelConfig.model,
        }),
      });
      if (!res.ok) return false;

      const created = LearningSessionSchema.parse(await res.json());
      setSessions((prev) => [created, ...prev]);
      setActiveSessionKind('live');
      setActiveSessionId(created.id);
      activeViewRef.current = { kind: 'live', sessionId: created.id };
      setSessionLabs([]);
      setActiveLabId(null);
      setSessionLesson(null);
      setRecentLessonChange(null);
      setPendingSelectionQuoteState(null);
      setStageModeState('reading');
      setHealing(INITIAL_HEALING);
      setBridge(INITIAL_BRIDGE);
      setMessages(buildLiveWelcomeMessages(modelConfig, created.id));
      updateLayout((prev) => ({ ...prev, chatOpen: true, stageOpen: true }));
      setHasUnreadChat(false);

      const promptLines = [
        `请为我开启关于「${input.title}」${input.category ? `（${input.category}）` : ''}的针对性复习活教材与交互式课件。`,
        input.notes ? `我之前的学习备注：${input.notes}` : '',
        input.evidenceSummary ? `近期错因/掌握证据：${input.evidenceSummary}` : '',
        '请针对薄弱环节生成结构清晰的复习活教材，并在右侧附带可验证直觉的核心交互式课件。',
      ].filter(Boolean);

      void runLiveTurn({
        sessionIdOverride: created.id,
        userDisplayText: `开启「${input.title}」针对性复习会话`,
        message: promptLines.join('\n'),
      });
      return true;
    },
    [modelConfig, runLiveTurn, updateLayout],
  );

  const stopStreaming = useCallback(async () => {
    const turnId = activeTurnIdRef.current;
    if (turnId) {
      await fetch(`/api/turns/${turnId}/abort`, { method: 'POST' }).catch(() => {});
    }
    cleanupLocalStream();
    setMessages((prev) =>
      prev.map((m) =>
        m.status === 'streaming'
          ? {
              ...m,
              tag: 'Pi 私教 · 已中止',
              text: m.text || '（已手动中止本次回复）',
              status: 'aborted',
            }
          : m,
      ),
    );
  }, [cleanupLocalStream]);

  const recordSyncState = useCallback(
    (msg: SandboxSyncStateMessage) => {
      setBridge((prev) => ({
        ...prev,
        syncCount: prev.syncCount + 1,
        lastReason: msg.reason ?? 'sync',
        snapshot: msg.snapshot,
      }));

      // 在实时个人会话中将防抖后的画布快照静默持久化到后端课件记录（绝不触发 LLM 对话或未读提醒）
      if (activeSessionKind === 'live' && activeLabId) {
        void fetch(`/api/labs/${activeLabId}/snapshot`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            snapshot: msg.snapshot,
            reason: msg.reason,
          }),
        }).catch(() => {});
      }
    },
    [activeLabId, activeSessionKind],
  );

  const recordMilestone = useCallback(
    (msg: SandboxEmitMilestoneMessage) => {
      setBridge((prev) => ({
        ...prev,
        milestoneCount: prev.milestoneCount + 1,
        lastReason: `milestone:${msg.kind}`,
        snapshot: msg.snapshot ?? prev.snapshot,
      }));

      // 左侧对话区收起时绝不强行弹出挤压画布，仅点亮顶栏对话开关未读提示圆点
      if (!chatOpenRef.current) {
        setHasUnreadChat(true);
      }

      if (activeSessionKind === 'live' && modelConfig) {
        void runLiveTurn({
          userDisplayText: msg.summary,
          milestone: msg,
        });
        return;
      }

      const reply = buildDemoMilestoneReply(activeDemo, msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `milestone-${Date.now()}-${prev.length}`,
          role: 'milestone',
          tag: reply.tag,
          text: `${msg.summary}\n\n${reply.text}`,
          timestamp: '刚刚',
        },
      ]);
    },
    [activeDemo, activeSessionKind, modelConfig, runLiveTurn],
  );

  const executeLabHeal = useCallback(
    async (labId: string, runtimeErr: SandboxRuntimeErrorMessage, manualRetry: boolean) => {
      if (!modelConfig || healInFlightRef.current) return;

      const currentAttempts = autoHealAttemptsForLabRef.current.get(labId) ?? 0;
      if (!manualRetry && currentAttempts >= 2) {
        setHealing({
          status: 'failed',
          attempt: currentAttempts,
          maxAttempts: 2,
          circuitBroken: true,
          message: `自动修复已达到上限（2 次），请手动重试或查看课件源码。错误：${runtimeErr.message}`,
          lastRuntimeError: runtimeErr,
        });
        return;
      }

      healInFlightRef.current = true;
      const nextAttempt = currentAttempts + 1;
      if (!manualRetry) {
        autoHealAttemptsForLabRef.current.set(labId, nextAttempt);
      }

      setHealing({
        status: 'healing',
        attempt: nextAttempt,
        maxAttempts: 2,
        circuitBroken: false,
        message: manualRetry
          ? '正在手动重试修复课件...'
          : `正在自动修复课件（第 ${nextAttempt} / 2 次）...`,
        lastRuntimeError: runtimeErr,
      });

      try {
        const res = await fetch(`/api/labs/${labId}/heal`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            errorMessage: runtimeErr.message,
            line: runtimeErr.line,
            col: runtimeErr.col,
            stack: runtimeErr.stack,
            manualRetry,
          }),
        });
        if (res.status === 400) {
          const errBody = (await res
            .clone()
            .json()
            .catch(() => null)) as { code?: string } | null;
          if (errBody?.code === 'MODEL_CONFIG_REQUIRED') {
            setSettingsTab('model');
            setIsSettingsOpen(true);
            setHealing(INITIAL_HEALING);
            return;
          }
        }

        const contentType = res.headers.get('content-type') ?? '';
        if (contentType.includes('text/event-stream')) {
          await consumeSseResponse(res, (envelope) => {
            const payload = envelope.payload;
            if (payload.type === 'lab_healed') {
              const healedLab = payload.lab;
              setSessionLabs((prev) =>
                prev.map((item) => (item.id === healedLab.id ? healedLab : item)),
              );
            } else if (payload.type === 'lab_healing_status') {
              setHealing((prev) => ({
                ...prev,
                status: payload.status,
                attempt: payload.attempt,
                maxAttempts: payload.maxAttempts,
                circuitBroken: payload.circuitBroken,
                message: payload.message ?? prev.message,
              }));
            }
          });
        } else {
          const json = (await res.json()) as {
            lab?: InteractiveLab;
            healed?: boolean;
            circuitBroken?: boolean;
            attempt?: number;
            maxAttempts?: number;
            error?: string;
          };
          if (json.lab) {
            const updatedLab = json.lab;
            setSessionLabs((prev) =>
              prev.map((item) => (item.id === updatedLab.id ? updatedLab : item)),
            );
          }
          setHealing({
            status: json.healed ? 'healed' : 'failed',
            attempt: json.attempt ?? nextAttempt,
            maxAttempts: json.maxAttempts ?? 2,
            circuitBroken: Boolean(json.circuitBroken),
            message: json.healed
              ? `课件已自动修复（第 ${json.attempt ?? nextAttempt} 次）`
              : (json.error ?? '课件修复失败'),
            lastRuntimeError: runtimeErr,
          });
        }
      } catch (err) {
        setHealing({
          status: 'failed',
          attempt: nextAttempt,
          maxAttempts: 2,
          circuitBroken: !manualRetry && nextAttempt >= 2,
          message: err instanceof Error ? err.message : '课件自动修复请求失败',
          lastRuntimeError: runtimeErr,
        });
      } finally {
        healInFlightRef.current = false;
      }
    },
    [modelConfig],
  );

  const handleSandboxRuntimeError = useCallback(
    async (err: SandboxRuntimeErrorMessage) => {
      if (activeSessionKind !== 'live' || !activeLabId) return;
      await executeLabHeal(activeLabId, err, false);
    },
    [activeLabId, activeSessionKind, executeLabHeal],
  );

  const manualRetryLabHeal = useCallback(async () => {
    if (!activeLabId || !healing.lastRuntimeError) return;
    await executeLabHeal(activeLabId, healing.lastRuntimeError, true);
  }, [activeLabId, executeLabHeal, healing.lastRuntimeError]);

  const regenerateLab = useCallback(
    async (labId: string) => {
      if (!modelConfig) {
        setSettingsTab('model');
        setIsSettingsOpen(true);
        return;
      }
      setRegeneratingLabId(labId);
      setActiveLabId(labId);
      setHealing(INITIAL_HEALING);
      setSessionLabs((prev) =>
        prev.map((item) =>
          item.id === labId ? { ...item, status: 'generating', html: '', lastError: null } : item,
        ),
      );
      const markRegenerateFailed = (message: string) => {
        setSessionLabs((prev) =>
          prev.map((item) =>
            item.id === labId ? { ...item, status: 'failed', html: '', lastError: message } : item,
          ),
        );
      };

      try {
        const res = await fetch(`/api/labs/${labId}/regenerate`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const body = (await res.json().catch(() => null)) as
          | { lab?: unknown; message?: string; code?: string }
          | unknown;
        if (
          res.status === 400 &&
          body &&
          typeof body === 'object' &&
          'code' in body &&
          body.code === 'MODEL_CONFIG_REQUIRED'
        ) {
          setSettingsTab('model');
          setIsSettingsOpen(true);
          return;
        }
        if (res.ok) {
          const regenerated = InteractiveLabSchema.parse(body);
          setSessionLabs((prev) =>
            prev.map((item) => (item.id === regenerated.id ? regenerated : item)),
          );
          setActiveLabId(regenerated.id);
          setStageModeState('lab');
          openStagePanel();
          autoHealAttemptsForLabRef.current.delete(regenerated.id);
          return;
        }

        const errBody =
          body && typeof body === 'object' ? (body as { lab?: unknown; message?: string }) : null;
        const parsedFailedLab = errBody?.lab ? InteractiveLabSchema.safeParse(errBody.lab) : null;
        if (parsedFailedLab?.success) {
          setSessionLabs((prev) =>
            prev.map((item) => (item.id === parsedFailedLab.data.id ? parsedFailedLab.data : item)),
          );
        } else {
          markRegenerateFailed(errBody?.message ?? `交互式课件重新生成失败（HTTP ${res.status}）`);
        }
      } catch (err) {
        markRegenerateFailed(err instanceof Error ? err.message : '交互式课件重新生成请求失败');
      } finally {
        setRegeneratingLabId((prev) => (prev === labId ? null : prev));
      }
    },
    [modelConfig, openStagePanel],
  );

  const selectLab = useCallback(
    (labId: string | null) => {
      setActiveLabId(labId);
      setHealing(INITIAL_HEALING);
      if (labId) {
        setStageModeState('lab');
        openStagePanel();
      }
    },
    [openStagePanel],
  );

  const clearAutoSwitchSignal = useCallback(() => setLastAutoSwitchedLabId(null), []);
  const openSettings = useCallback((tab: SettingsTab = 'model') => {
    setSettingsTab(tab);
    setIsSettingsOpen(true);
  }, []);
  const closeSettings = useCallback(() => setIsSettingsOpen(false), []);

  const activeLab = sessionLabs.find((lab) => lab.id === activeLabId) ?? null;
  const isHealthDegraded =
    !healthLoading &&
    (healthError !== null ||
      health === null ||
      health.status !== 'ok' ||
      !health.services.postgres.ok ||
      !health.services.redis.ok);
  const isResearchDegraded =
    !healthLoading &&
    health !== null &&
    (Boolean(health.researchDegraded) ||
      (health.services.searxng !== undefined && !health.services.searxng.ok));

  return (
    <WorkbenchContext.Provider
      value={{
        theme,
        themePreference,
        setThemePreference,
        hasModelConfig: modelConfig !== null,
        activeSessionKind,
        modelConfig,
        saveModelConfig,
        clearModelConfig,
        activeDemo,
        isDemoViewConfirmed,
        selectDemoSession,
        stageMode,
        setStageMode,
        lessonTocOpen,
        setLessonTocOpen,
        pendingScrollSectionId,
        requestScrollToSection,
        clearScrollToSection,
        dueReviewCount,
        health,
        healthError,
        healthLoading,
        isHealthDegraded,
        isResearchDegraded,
        refreshHealth,
        sessions,
        sessionsLoaded,
        sessionLoadError,
        activeSessionId,
        createNewSession,
        startTargetedReviewSession,
        selectSession,
        enterEmptyLiveState,
        suppressNextAutoRedirect,
        consumeSuppressAutoRedirect,
        renameSession,
        deleteSession,
        layout,
        isCompact,
        compactDrawerOpen: isCompact && compactDrawerOpen,
        setCompactDrawerOpen,
        toggleSidebar,
        setSidebarOpen,
        toggleChatPanel,
        toggleStagePanel,
        openStagePanel,
        setChatWidthRatio,
        resetChatWidthRatio,
        canCollapseChat: layout.stageOpen,
        canCollapseStage: layout.chatOpen,
        hasUnreadChat: !layout.chatOpen && hasUnreadChat,
        messages,
        appendMessage,
        sendMessage,
        distillMessageToLesson,
        isStreaming,
        stopStreaming,
        totalTokens,
        sessionLabs,
        activeLab,
        sessionLesson,
        recentLessonChange,
        clearRecentLessonChange,
        pendingSelectionQuote,
        setPendingSelectionQuote,
        selectLab,
        lastAutoSwitchedLabId,
        clearAutoSwitchSignal,
        healing,
        handleSandboxRuntimeError,
        manualRetryLabHeal,
        regeneratingLabId,
        regenerateLab,
        bridge,
        recordSyncState,
        recordMilestone,
        isSettingsOpen,
        settingsTab,
        openSettings,
        setSettingsTab,
        closeSettings,
      }}
    >
      {children}
    </WorkbenchContext.Provider>
  );
}

/**
 * 读取工作台全局上下文（主题、模型配置、统一会话管理、三区折叠布局、流式对话、课件自修复与 TutorBridge 遥测）。
 * @returns
 */
export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbench must be used inside WorkbenchProvider');
  }
  return ctx;
}
