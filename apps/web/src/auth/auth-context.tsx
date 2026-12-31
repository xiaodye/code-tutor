import { AuthResponseSchema, type AuthUser } from '@warm-tutor/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/** 认证弹窗默认激活模式 */
export type AuthModalMode = 'login' | 'register';

/** 全局轻量认证上下文对外暴露的状态与操作 */
export interface AuthContextValue {
  /** 当前已登录用户信息（未登录或尚未探测完成时为 null） */
  user: AuthUser | null;
  /** 首次 `/api/auth/me` 探测是否已完成 */
  authReady: boolean;
  /** 是否正在执行注册/登录/退出请求 */
  isSubmitting: boolean;
  /** 侧边栏认证弹窗是否打开 */
  authModalOpen: boolean;
  /** 认证弹窗当前激活模式（login | register） */
  authModalMode: AuthModalMode;
  /** 打开认证弹窗并可指定默认 Tab */
  openAuthModal: (mode?: AuthModalMode) => void;
  /** 关闭认证弹窗 */
  closeAuthModal: () => void;
  /** 主动重新向服务端查询当前登录态 */
  refreshAuth: () => Promise<AuthUser | null>;
  /** 使用邮箱与密码注册并自动登录 */
  register: (email: string, password: string) => Promise<AuthUser>;
  /** 使用邮箱与密码登录 */
  login: (email: string, password: string) => Promise<AuthUser>;
  /** 退出登录并销毁服务端 Session */
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body.message === 'string' && body.message.trim()) {
      return body.message;
    }
  } catch {
    // 忽略非 JSON 错误体
  }
  return fallback;
}

/**
 * 全局认证状态 Provider：通过同源 `credentials: 'include'` Cookie 与 `/api/auth/*` 通信。
 * @param props 组件属性
 * @returns
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');

  const refreshAuth = useCallback((): Promise<AuthUser | null> => {
    return fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        if (!response.ok) {
          setUser(null);
          return null;
        }
        const raw = await response.json();
        const parsed = AuthResponseSchema.safeParse(raw);
        if (!parsed.success) {
          setUser(null);
          return null;
        }
        setUser(parsed.data.user);
        return parsed.data.user;
      })
      .catch(() => {
        setUser(null);
        return null;
      })
      .finally(() => {
        setAuthReady(true);
      });
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        if (!active) return;
        if (!response.ok) {
          setUser(null);
          return;
        }
        const raw = await response.json();
        const parsed = AuthResponseSchema.safeParse(raw);
        if (!active) return;
        setUser(parsed.success ? parsed.data.user : null);
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
      })
      .finally(() => {
        if (!active) return;
        setAuthReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const register = useCallback(
    (email: string, password: string): Promise<AuthUser> => {
      setIsSubmitting(true);
      return fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error(await parseErrorMessage(response, '注册失败，请检查输入信息'));
          }
          const parsed = AuthResponseSchema.parse(await response.json());
          // 身份切换前清空上一会话的查询与变更缓存，避免跨账号闪现旧数据
          queryClient.clear();
          setUser(parsed.user);
          setAuthReady(true);
          setAuthModalOpen(false);
          return parsed.user;
        })
        .finally(() => {
          setIsSubmitting(false);
        });
    },
    [queryClient],
  );

  const login = useCallback(
    (email: string, password: string): Promise<AuthUser> => {
      setIsSubmitting(true);
      return fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error(await parseErrorMessage(response, '邮箱或密码错误'));
          }
          const parsed = AuthResponseSchema.parse(await response.json());
          // 身份切换前清空上一会话的查询与变更缓存，避免跨账号闪现旧数据
          queryClient.clear();
          setUser(parsed.user);
          setAuthReady(true);
          setAuthModalOpen(false);
          return parsed.user;
        })
        .finally(() => {
          setIsSubmitting(false);
        });
    },
    [queryClient],
  );

  const logout = useCallback((): Promise<void> => {
    setIsSubmitting(true);
    return fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    })
      .then(() => undefined)
      .finally(() => {
        queryClient.clear();
        setUser(null);
        setAuthReady(true);
        setIsSubmitting(false);
      });
  }, [queryClient]);

  const openAuthModal = useCallback((mode: AuthModalMode = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      isSubmitting,
      authModalOpen,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      refreshAuth,
      register,
      login,
      logout,
    }),
    [
      user,
      authReady,
      isSubmitting,
      authModalOpen,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      refreshAuth,
      register,
      login,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * 读取全局轻量认证状态与操作方法。
 * @returns
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
