import {
  type BridgeSnapshot,
  type DemoId,
  type HealthResponse,
  HealthResponseSchema,
  type InteractiveLab,
  type LearningSession,
  LearningSessionSchema,
  type ModelConfig,
  ModelConfigSchema,
  type SandboxEmitMilestoneMessage,
  type SandboxRuntimeErrorMessage,
  type SandboxSyncStateMessage,
  SessionDetailResponseSchema,
  type ThemeMode,
  ThemeModeSchema,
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
import {
  consumeSseResponse,
  readActiveTurnResume,
  writeActiveTurnResume,
} from '../chat/sse-client';
import { getDemoDefinition } from '../demos/registry';
import {
  DEFAULT_PANEL_LAYOUT,
  isCompactViewport,
  type PanelLayoutState,
  readStoredPanelLayout,
  sanitizePanelLayout,
  writeStoredPanelLayout,
} from './layout-storage';

/** 当前激活会话的来源分类（内置只读示例或个人可写会话） */
export type ActiveSessionKind = 'demo' | 'live';

/** 左侧私教对话流中的单条消息记录 */
export interface ChatMessage {
  /** 消息在当前会话中的唯一标识 */
  id: string;
  /** 消息角色：私教回复、学习者提问或课件里程碑点拨 */
  role: 'tutor' | 'user' | 'milestone';
  /** 消息卡片顶部的语义标签（如“苏格拉底引导”“里程碑点拨”） */
  tag?: string;
  /** 展示给学习者的正文内容 */
  text: string;
  /** 模型流式思考过程文本（可选） */
  thinking?: string;
  /** 当前正在执行或已完成的工具状态摘要列表 */
  toolCalls?: Array<TurnToolCallRecord & { running?: boolean }>;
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

/** 待跳转高亮的源码引用定位信息 */
export interface SourceCitationTarget {
  /** 相对工作区根目录的源码路径 */
  path: string;
  /** 高亮起始行号（1-based） */
  startLine: number;
  /** 高亮结束行号（1-based） */
  endLine: number;
}

interface WorkbenchContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (next: ThemeMode) => void;
  hasModelConfig: boolean;
  activeSessionKind: ActiveSessionKind;
  modelConfig: ModelConfig | null;
  saveModelConfig: (config: ModelConfig) => Promise<void>;
  clearModelConfig: () => void;
  activeDemo: DemoId;
  selectDemoSession: (demo: DemoId) => void;
  health: HealthResponse | null;
  healthError: string | null;
  healthLoading: boolean;
  refreshHealth: () => Promise<void>;
  sessions: LearningSession[];
  activeSessionId: string | null;
  createNewSession: () => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  renameSession: (sessionId: string, nextTitle: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  layout: PanelLayoutState;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleChatPanel: () => void;
  toggleStagePanel: () => void;
  openStagePanel: () => void;
  canCollapseChat: boolean;
  canCollapseStage: boolean;
  hasUnreadChat: boolean;
  messages: ChatMessage[];
  appendMessage: (message: Omit<ChatMessage, 'id' | 'timestamp'>) => void;
  sendMessage: (text: string) => Promise<void>;
  isStreaming: boolean;
  stopStreaming: () => Promise<void>;
  totalTokens: number;
  sessionLabs: InteractiveLab[];
  activeLab: InteractiveLab | null;
  selectLab: (labId: string | null) => void;
  lastAutoSwitchedLabId: string | null;
  clearAutoSwitchSignal: () => void;
  healing: LabHealingState;
  handleSandboxRuntimeError: (err: SandboxRuntimeErrorMessage) => Promise<void>;
  manualRetryLabHeal: () => Promise<void>;
  bridge: BridgeTelemetry;
  recordSyncState: (msg: SandboxSyncStateMessage) => void;
  recordMilestone: (msg: SandboxEmitMilestoneMessage) => void;
  activeWorkspaceId: string | null;
  setActiveWorkspaceId: (id: string | null) => void;
  pendingCitation: SourceCitationTarget | null;
  openSourceCitation: (target: SourceCitationTarget) => void;
  clearPendingCitation: () => void;
  isSettingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
}

const THEME_STORAGE_KEY = 'codetutor.theme';
const MODEL_CONFIG_STORAGE_KEY = 'codetutor.modelConfig';
const themeListeners = new Set<() => void>();

function readStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const parsed = ThemeModeSchema.safeParse(window.localStorage.getItem(THEME_STORAGE_KEY));
    return parsed.success ? parsed.data : 'dark';
  } catch {
    return 'dark';
  }
}

function readStoredModelConfig(): ModelConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MODEL_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = ModelConfigSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

function writeStoredTheme(next: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  for (const listener of themeListeners) {
    listener();
  }
}

function applyThemeToDocument(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.remove('dark', 'light');
  root.classList.add(mode);
  root.dataset.theme = mode;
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
function buildLiveWelcomeMessages(config: ModelConfig, idSuffix: string): ChatMessage[] {
  return [
    {
      id: `live-welcome-${idSuffix}`,
      role: 'tutor',
      tag: `Pi 实时私教 · ${config.provider}/${config.model}`,
      text: '告诉我你想深入理解的算法、系统原理或源码模块，我会通过苏格拉底式提问引导你，并在需要时生成交互实验课件。',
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
  const theme = useSyncExternalStore<ThemeMode>(subscribeTheme, readStoredTheme, () => 'dark');
  const [modelConfig, setModelConfig] = useState<ModelConfig | null>(null);
  const [activeSessionKind, setActiveSessionKind] = useState<ActiveSessionKind>('demo');
  const [activeDemo, setActiveDemoState] = useState<DemoId>('dijkstra');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(true);
  const [sessions, setSessions] = useState<LearningSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [layout, setLayout] = useState<PanelLayoutState>(DEFAULT_PANEL_LAYOUT);
  const [hasUnreadChat, setHasUnreadChat] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => buildInitialMessages('dijkstra'));
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [totalTokens, setTotalTokens] = useState<number>(0);
  const [sessionLabs, setSessionLabs] = useState<InteractiveLab[]>([]);
  const [activeLabId, setActiveLabId] = useState<string | null>(null);
  const [lastAutoSwitchedLabId, setLastAutoSwitchedLabId] = useState<string | null>(null);
  const [healing, setHealing] = useState<LabHealingState>(INITIAL_HEALING);
  const [bridge, setBridge] = useState<BridgeTelemetry>(INITIAL_BRIDGE);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [pendingCitation, setPendingCitation] = useState<SourceCitationTarget | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);

  const activeTurnIdRef = useRef<string | null>(null);
  const streamingSessionIdRef = useRef<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const healInFlightRef = useRef<boolean>(false);
  const autoHealAttemptsForLabRef = useRef<Map<string, number>>(new Map());
  const chatOpenRef = useRef<boolean>(DEFAULT_PANEL_LAYOUT.chatOpen);
  const sessionsRef = useRef<LearningSession[]>([]);
  const activeViewRef = useRef<{ kind: ActiveSessionKind; sessionId: string | null }>({
    kind: 'demo',
    sessionId: null,
  });

  useEffect(() => {
    chatOpenRef.current = layout.chatOpen;
    if (layout.chatOpen) {
      setHasUnreadChat(false);
    }
  }, [layout.chatOpen]);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    activeViewRef.current = { kind: activeSessionKind, sessionId: activeSessionId };
  }, [activeSessionId, activeSessionKind]);

  // 客户端安全恢复持久化三区面板折叠偏好（避免 SSR Hydration 偏差）
  useEffect(() => {
    const storedLayout = readStoredPanelLayout();
    if (storedLayout) {
      setLayout(storedLayout);
      return;
    }
    if (isCompactViewport()) {
      setLayout(sanitizePanelLayout(undefined, true));
    }
  }, []);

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
    setLayout((prev) => {
      const next = sanitizePanelLayout(updater(prev));
      writeStoredPanelLayout(next);
      return next;
    });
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
      return { ...prev, chatOpen: !prev.chatOpen };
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

  const setTheme = useCallback((next: ThemeMode) => {
    writeStoredTheme(next);
  }, []);

  const toggleTheme = useCallback(() => {
    writeStoredTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme]);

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

  const loadSessionDetail = useCallback(async (sessionId: string) => {
    const res = await fetch(`/api/sessions/${sessionId}`);
    if (!res.ok) return;
    const detail = SessionDetailResponseSchema.parse(await res.json());
    setActiveSessionKind('live');
    setActiveSessionId(detail.session.id);
    setSessionLabs(detail.labs);
    setActiveLabId(detail.session.activeLabId ?? detail.labs[0]?.id ?? null);
    if (detail.session.activeWorkspaceId) {
      setActiveWorkspaceId(detail.session.activeWorkspaceId);
    }
    setHealing(INITIAL_HEALING);
    setBridge(INITIAL_BRIDGE);

    const mappedMessages: ChatMessage[] = detail.turns.map((turn) => ({
      id: turn.id,
      role: turn.role === 'assistant' ? 'tutor' : turn.role,
      tag:
        turn.role === 'milestone'
          ? `里程碑唤醒 · ${turn.milestoneKind ?? 'event'}`
          : turn.role === 'assistant'
            ? turn.status === 'aborted'
              ? 'Pi 私教 · 已中止'
              : 'Pi 私教'
            : undefined,
      text: turn.content,
      thinking: turn.thinking || undefined,
      toolCalls: turn.toolCalls,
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
              text: '告诉我你想深入理解的算法、系统原理或源码模块，我会通过苏格拉底式提问引导你，并在需要时生成交互实验课件。',
              timestamp: '刚刚',
            },
          ],
    );
  }, []);

  const ensureLiveSession = useCallback(
    async (cfg: ModelConfig): Promise<string> => {
      if (activeSessionId) return activeSessionId;
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '新学习会话',
          modelProvider: cfg.provider,
          modelName: cfg.model,
          ...(activeWorkspaceId ? { activeWorkspaceId } : {}),
        }),
      });
      if (!res.ok) throw new Error('创建学习会话失败');
      const created = LearningSessionSchema.parse(await res.json());
      setSessions((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setActiveSessionKind('live');
      setActiveSessionId(created.id);
      return created.id;
    },
    [activeSessionId, activeWorkspaceId],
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
      } else if (payload.type === 'lab_generated') {
        const lab = payload.lab;
        setSessionLabs((prev) => [lab, ...prev.filter((item) => item.id !== lab.id)]);
        setActiveLabId(lab.id);
        setLastAutoSwitchedLabId(lab.id);
        openStagePanel();
        setHealing(INITIAL_HEALING);
        autoHealAttemptsForLabRef.current.delete(lab.id);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, labId: lab.id } : m)),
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

  // 客户端初始化：恢复本地模型配置、历史会话与可能中断的 SSE 断点重放
  useEffect(() => {
    const stored = readStoredModelConfig();
    if (!stored) return;

    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setModelConfig(stored);
      setActiveSessionKind('live');

      try {
        const res = await fetch('/api/sessions');
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { sessions: unknown[] };
        const list = body.sessions.map((item) => LearningSessionSchema.parse(item));
        if (cancelled) return;
        setSessions(list);
        const resume = readActiveTurnResume();
        const targetSessionId = resume?.sessionId ?? list[0]?.id ?? null;
        if (targetSessionId) {
          await loadSessionDetail(targetSessionId);
        } else {
          setActiveSessionId(null);
          setSessionLabs([]);
          setActiveLabId(null);
          setMessages(buildLiveWelcomeMessages(stored, 'ready'));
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
  }, [handleSseEnvelope, loadSessionDetail]);

  const createNewSession = useCallback(async () => {
    if (!modelConfig) {
      setIsSettingsOpen(true);
      return;
    }
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '新学习会话',
        modelProvider: modelConfig.provider,
        modelName: modelConfig.model,
        ...(activeWorkspaceId ? { activeWorkspaceId } : {}),
      }),
    });
    if (!res.ok) return;
    const created = LearningSessionSchema.parse(await res.json());
    setSessions((prev) => [created, ...prev]);
    setActiveSessionKind('live');
    setActiveSessionId(created.id);
    setSessionLabs([]);
    setActiveLabId(null);
    setHealing(INITIAL_HEALING);
    setBridge(INITIAL_BRIDGE);
    setMessages(buildLiveWelcomeMessages(modelConfig, created.id));
  }, [activeWorkspaceId, modelConfig]);

  const selectSession = useCallback(
    async (sessionId: string) => {
      await loadSessionDetail(sessionId);
    },
    [loadSessionDetail],
  );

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
    async (sessionId: string) => {
      const deletingActiveLive =
        activeViewRef.current.kind === 'live' && activeViewRef.current.sessionId === sessionId;

      if (streamingSessionIdRef.current === sessionId) {
        cleanupLocalStream();
      }

      const res = await fetch(`/api/sessions/${sessionId}`, { method: 'DELETE' });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errJson.message || '删除学习会话失败');
      }

      const sortedCurrent = [...sessionsRef.current].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
      const deletedIdx = sortedCurrent.findIndex((item) => item.id === sessionId);
      const remaining = sortedCurrent.filter((item) => item.id !== sessionId);
      setSessions(remaining);

      if (!deletingActiveLive) {
        return;
      }

      if (remaining.length > 0) {
        const nextIndex = Math.min(Math.max(deletedIdx, 0), remaining.length - 1);
        const nextSession = remaining[nextIndex];
        if (nextSession) {
          await loadSessionDetail(nextSession.id);
          return;
        }
      }

      // 删空最后一条个人会话：进入干净的新会话待发送空态（首问时再按需落库）
      setActiveSessionKind('live');
      setActiveSessionId(null);
      setSessionLabs([]);
      setActiveLabId(null);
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
    },
    [cleanupLocalStream, loadSessionDetail, modelConfig],
  );

  const saveModelConfig = useCallback(
    async (config: ModelConfig) => {
      try {
        window.localStorage.setItem(MODEL_CONFIG_STORAGE_KEY, JSON.stringify(config));
      } catch {
        // Ignore storage write errors.
      }
      setModelConfig(config);
      setActiveSessionKind('live');

      try {
        const listRes = await fetch('/api/sessions');
        if (listRes.ok) {
          const body = (await listRes.json()) as { sessions: unknown[] };
          const list = body.sessions.map((item) => LearningSessionSchema.parse(item));
          setSessions(list);
          if (list[0]) {
            await loadSessionDetail(list[0].id);
            return;
          }
        }
        const createRes = await fetch('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: '新学习会话',
            modelProvider: config.provider,
            modelName: config.model,
          }),
        });
        if (createRes.ok) {
          const created = LearningSessionSchema.parse(await createRes.json());
          setSessions([created]);
          setActiveSessionId(created.id);
        }
      } catch {
        // Fallback cleanly if backend isn't running yet.
      }

      setSessionLabs([]);
      setActiveLabId(null);
      setHealing(INITIAL_HEALING);
      setBridge(INITIAL_BRIDGE);
      setMessages(buildLiveWelcomeMessages(config, `${Date.now()}`));
    },
    [loadSessionDetail],
  );

  const selectDemoSession = useCallback((nextDemo: DemoId) => {
    setActiveSessionKind('demo');
    setActiveDemoState(nextDemo);
    setActiveLabId(null);
    setHealing(INITIAL_HEALING);
    setBridge(INITIAL_BRIDGE);
    setMessages(buildInitialMessages(nextDemo));
  }, []);

  const clearModelConfig = useCallback(() => {
    try {
      window.localStorage.removeItem(MODEL_CONFIG_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors.
    }
    cleanupLocalStream();
    setModelConfig(null);
    setSessions([]);
    setActiveSessionId(null);
    setSessionLabs([]);
    setActiveLabId(null);

    if (activeViewRef.current.kind === 'live') {
      setActiveSessionKind('demo');
      setActiveDemoState('dijkstra');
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
    }) => {
      if (!modelConfig) return;
      const sessionId = await ensureLiveSession(modelConfig);
      activeViewRef.current = { kind: 'live', sessionId };
      const existingSession = sessionsRef.current.find((s) => s.id === sessionId);
      const shouldSyncTitle = !existingSession || existingSession.title === '新学习会话';

      const userMsgId = `u-${Date.now()}`;
      const assistantMsgId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: options.milestone ? 'milestone' : 'user',
          tag: options.milestone ? `里程碑唤醒 · ${options.milestone.kind}` : undefined,
          text: options.userDisplayText,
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
        const response = await fetch(`/api/sessions/${sessionId}/turns`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            ...(options.message ? { message: options.message } : {}),
            modelConfig,
            ...(bridge.snapshot ? { snapshot: bridge.snapshot } : {}),
            ...(activeLabId ? { labId: activeLabId } : {}),
            ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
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
          const errJson = (await response.json().catch(() => ({}))) as { message?: string };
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
      activeWorkspaceId,
      bridge.snapshot,
      ensureLiveSession,
      handleSseEnvelope,
      modelConfig,
      refreshSessionsList,
    ],
  );

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (activeSessionKind !== 'live' || !modelConfig) return;
      await runLiveTurn({ userDisplayText: trimmed, message: trimmed });
    },
    [activeSessionKind, modelConfig, runLiveTurn],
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
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            errorMessage: runtimeErr.message,
            line: runtimeErr.line,
            col: runtimeErr.col,
            stack: runtimeErr.stack,
            modelConfig,
            manualRetry,
          }),
        });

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

  const selectLab = useCallback(
    (labId: string | null) => {
      setActiveLabId(labId);
      setHealing(INITIAL_HEALING);
      if (labId) {
        openStagePanel();
      }
    },
    [openStagePanel],
  );

  const clearAutoSwitchSignal = useCallback(() => setLastAutoSwitchedLabId(null), []);
  const openSourceCitation = useCallback(
    (target: SourceCitationTarget) => {
      setPendingCitation(target);
      openStagePanel();
    },
    [openStagePanel],
  );
  const clearPendingCitation = useCallback(() => setPendingCitation(null), []);
  const openSettings = useCallback(() => setIsSettingsOpen(true), []);
  const closeSettings = useCallback(() => setIsSettingsOpen(false), []);

  const activeLab = sessionLabs.find((lab) => lab.id === activeLabId) ?? null;

  return (
    <WorkbenchContext.Provider
      value={{
        theme,
        toggleTheme,
        setTheme,
        hasModelConfig: modelConfig !== null,
        activeSessionKind,
        modelConfig,
        saveModelConfig,
        clearModelConfig,
        activeDemo,
        selectDemoSession,
        health,
        healthError,
        healthLoading,
        refreshHealth,
        sessions,
        activeSessionId,
        createNewSession,
        selectSession,
        renameSession,
        deleteSession,
        layout,
        toggleSidebar,
        setSidebarOpen,
        toggleChatPanel,
        toggleStagePanel,
        openStagePanel,
        canCollapseChat: layout.stageOpen,
        canCollapseStage: layout.chatOpen,
        hasUnreadChat,
        messages,
        appendMessage,
        sendMessage,
        isStreaming,
        stopStreaming,
        totalTokens,
        sessionLabs,
        activeLab,
        selectLab,
        lastAutoSwitchedLabId,
        clearAutoSwitchSignal,
        healing,
        handleSandboxRuntimeError,
        manualRetryLabHeal,
        bridge,
        recordSyncState,
        recordMilestone,
        activeWorkspaceId,
        setActiveWorkspaceId,
        pendingCitation,
        openSourceCitation,
        clearPendingCitation,
        isSettingsOpen,
        openSettings,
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
