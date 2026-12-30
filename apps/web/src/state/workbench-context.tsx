import {
  type BridgeSnapshot,
  type DemoId,
  type HealthResponse,
  HealthResponseSchema,
  type SandboxEmitMilestoneMessage,
  type SandboxSyncStateMessage,
  type ThemeMode,
  ThemeModeSchema,
} from '@code-tutor/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { getDemoDefinition } from '../demos/registry';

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

interface WorkbenchContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (next: ThemeMode) => void;
  activeDemo: DemoId;
  setActiveDemo: (demo: DemoId) => void;
  health: HealthResponse | null;
  healthError: string | null;
  healthLoading: boolean;
  refreshHealth: () => Promise<void>;
  messages: ChatMessage[];
  appendMessage: (message: Omit<ChatMessage, 'id' | 'timestamp'>) => void;
  bridge: BridgeTelemetry;
  recordSyncState: (msg: SandboxSyncStateMessage) => void;
  recordMilestone: (msg: SandboxEmitMilestoneMessage) => void;
  isSettingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
}

const THEME_STORAGE_KEY = 'codetutor.theme';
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
 * 根据当前选中的免 Key Demo 生成初始苏格拉底引导消息列表。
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
 * 在免 Key 演示模式下将沙箱里程碑事件转换为结构化苏格拉底引导回复。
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
        fallback: `干得漂亮！「${msg.summary}」。你可以试着改变初始参数再推演一轮，用自己的话总结一下刚才观察到的核心规律。`,
      },
      checkpoint: {
        tag: '里程碑记录 · 检查点',
        fallback: `已记录关键实验节点：「${msg.summary}」。欢迎继续探索，有疑问随时在左侧向我发问。`,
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
  const [activeDemo, setActiveDemoState] = useState<DemoId>('dijkstra');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(true);
  const [messages, setMessages] = useState<ChatMessage[]>(() => buildInitialMessages('dijkstra'));
  const [bridge, setBridge] = useState<BridgeTelemetry>(INITIAL_BRIDGE);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    writeStoredTheme(next);
  }, []);

  const toggleTheme = useCallback(() => {
    writeStoredTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme]);

  const setActiveDemo = useCallback((nextDemo: DemoId) => {
    setActiveDemoState(nextDemo);
    setBridge(INITIAL_BRIDGE);
    setMessages(buildInitialMessages(nextDemo));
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

  const recordSyncState = useCallback((msg: SandboxSyncStateMessage) => {
    setBridge((prev) => ({
      ...prev,
      syncCount: prev.syncCount + 1,
      lastReason: msg.reason ?? 'sync',
      snapshot: msg.snapshot,
    }));
  }, []);

  const recordMilestone = useCallback(
    (msg: SandboxEmitMilestoneMessage) => {
      setBridge((prev) => ({
        ...prev,
        milestoneCount: prev.milestoneCount + 1,
        lastReason: `milestone:${msg.kind}`,
        snapshot: msg.snapshot ?? prev.snapshot,
      }));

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
    [activeDemo],
  );

  const openSettings = useCallback(() => setIsSettingsOpen(true), []);
  const closeSettings = useCallback(() => setIsSettingsOpen(false), []);

  return (
    <WorkbenchContext.Provider
      value={{
        theme,
        toggleTheme,
        setTheme,
        activeDemo,
        setActiveDemo,
        health,
        healthError,
        healthLoading,
        refreshHealth,
        messages,
        appendMessage,
        bridge,
        recordSyncState,
        recordMilestone,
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
 * 读取工作台全局上下文（明暗主题、当前 Demo、后端健康状态、对话流与 TutorBridge 遥测）。
 */
export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbench must be used inside WorkbenchProvider');
  }
  return ctx;
}
