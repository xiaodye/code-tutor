import {
  type DemoId,
  type HealthResponse,
  HealthResponseSchema,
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

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: 'welcome-1',
    role: 'tutor',
    tag: '苏格拉底引导',
    text: '欢迎来到 CodeTutor！当前为免 API Key 演示工作台：左侧与我进行苏格拉底式对话，右侧可在「交互课件」「源码对照」「记忆图谱」三个学习舞台之间自由切换。',
    timestamp: '刚刚',
  },
];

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
  // Server snapshot is always 'dark' so SSR and initial hydration stay strictly consistent.
  const theme = useSyncExternalStore<ThemeMode>(subscribeTheme, readStoredTheme, () => 'dark');
  const [activeDemo, setActiveDemo] = useState<DemoId>('dijkstra');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(true);
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);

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
