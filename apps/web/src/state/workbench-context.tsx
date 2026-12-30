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

export interface ChatMessage {
  id: string;
  role: 'tutor' | 'user' | 'milestone';
  tag?: string;
  text: string;
  timestamp: string;
}

export interface BridgeTelemetry {
  syncCount: number;
  milestoneCount: number;
  lastReason: string;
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

function buildDemoMilestoneReply(msg: SandboxEmitMilestoneMessage): { tag: string; text: string } {
  switch (msg.kind) {
    case 'stuck':
      return {
        tag: '里程碑点拨 · 卡壳求助',
        text: `我看到你在实验中发起了求助：「${msg.summary}」。先别急着看结论——试着对比当前画布状态里的关键变量，想想如果只改动其中一个条件，下一步会发生什么变化？`,
      };
    case 'repeated_mistake':
      return {
        tag: '里程碑点拨 · 错因诊断',
        text: `注意到这里连续出现了偏差：「${msg.summary}」。让我们放慢节奏，回到这一步的前置不变量重新检查一次。`,
      };
    case 'lab_complete':
      return {
        tag: '里程碑复盘 · 实验通关',
        text: `干得漂亮！「${msg.summary}」。你可以试着改变初始参数再推演一轮，用自己的话总结一下刚才观察到的核心规律。`,
      };
    case 'checkpoint':
      return {
        tag: '里程碑记录 · 检查点',
        text: `已记录关键实验节点：「${msg.summary}」。欢迎继续探索，有疑问随时在左侧向我发问。`,
      };
  }
}

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: 'welcome-1',
    role: 'tutor',
    tag: '苏格拉底引导',
    text: '欢迎来到 CodeTutor！当前为免 API Key 演示工作台：左侧与我进行苏格拉底式对话，右侧可在「交互课件」「源码对照」「记忆图谱」三个学习舞台之间自由切换。',
    timestamp: '刚刚',
  },
];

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
  const [activeDemo, setActiveDemo] = useState<DemoId>('dijkstra');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(true);
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [bridge, setBridge] = useState<BridgeTelemetry>(INITIAL_BRIDGE);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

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

  const recordMilestone = useCallback((msg: SandboxEmitMilestoneMessage) => {
    setBridge((prev) => ({
      ...prev,
      milestoneCount: prev.milestoneCount + 1,
      lastReason: `milestone:${msg.kind}`,
      snapshot: msg.snapshot ?? prev.snapshot,
    }));

    const reply = buildDemoMilestoneReply(msg);
    setMessages((prev) => [
      ...prev,
      {
        id: `milestone-${Date.now()}-${prev.length}`,
        role: 'milestone',
        tag: reply.tag,
        text: reply.text,
        timestamp: '刚刚',
      },
    ]);
  }, []);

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
      }}
    >
      {children}
    </WorkbenchContext.Provider>
  );
}

export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) {
    throw new Error('useWorkbench must be used inside WorkbenchProvider');
  }
  return ctx;
}
