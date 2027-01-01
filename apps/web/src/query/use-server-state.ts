import type { HealthResponse, LearningSession, PublicModelConfig } from '@warm-tutor/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useAuth } from '../auth/auth-context';
import { useIsClient } from '../state/use-is-client';
import { fetchHealthStatus, fetchModelConfig, fetchSessions } from './api';
import { queryKeys } from './query-keys';

/** 健康检查查询及其派生的加载、错误与降级状态 */
export interface HealthStatusState {
  /** 最近一次解析成功的健康响应；失败或尚未完成时为 null */
  health: HealthResponse | null;
  /** 面向界面的健康检查错误文案；正常时为 null */
  healthError: string | null;
  /** 首次加载或手动刷新是否进行中 */
  healthLoading: boolean;
  /** 核心存储（PostgreSQL / Redis）是否处于降级或不可用状态 */
  isHealthDegraded: boolean;
  /** 联网调研依赖（SearXNG）是否处于降级状态 */
  isResearchDegraded: boolean;
  /** 手动重新检测后端健康状态 */
  refreshHealth: () => Promise<void>;
}

/** 当前用户的模型配置查询结果 */
export interface ModelConfigState {
  /** 当前登录用户的脱敏模型配置；未登录或未配置时为 null */
  modelConfig: PublicModelConfig | null;
  /** 当前用户是否已保存模型配置 */
  hasModelConfig: boolean;
}

/** 当前用户的学习会话列表查询结果 */
export interface SessionListState {
  /** 当前登录用户的学习会话列表；未登录或列表为空时复用稳定空数组 */
  sessions: LearningSession[];
  /** 首次会话列表请求是否已成功或失败结束（失败按空态处理） */
  sessionsLoaded: boolean;
  /** 会话列表查询是否成功返回（用于断线续传等一次性的后续流程） */
  isSuccess: boolean;
}

/** 未登录或列表为空时复用的稳定空数组，避免派生状态每次渲染产生新引用 */
const EMPTY_SESSIONS: LearningSession[] = [];

/**
 * 内部健康检查查询实现。
 * 全局查询由 Provider 以 enableFetch=true 持有唯一观察者；组件视图使用 enableFetch=false 只读取缓存，
 * 避免每个新挂载的观察者都因健康检查始终过期而额外触发一次请求。
 * @param enableFetch 是否允许该观察者在挂载时发起查询
 * @returns
 */
function useHealthQueryState(enableFetch: boolean): HealthStatusState {
  const isClient = useIsClient();
  const queryClient = useQueryClient();

  const healthQuery = useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => fetchHealthStatus(signal),
    enabled: enableFetch && isClient,
    staleTime: 0,
    // 保持健康检查刷新后产出新对象的语义，使设置页系统状态与降级提示按每次检测结果更新
    structuralSharing: false,
  });

  const health = healthQuery.data?.health ?? null;
  const healthError = healthQuery.data?.error ?? (healthQuery.isError ? '无法连接后端服务' : null);
  const healthLoading = healthQuery.isPending || healthQuery.isFetching;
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

  const refreshHealth = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: queryKeys.health });
  }, [queryClient]);

  return {
    health,
    healthError,
    healthLoading,
    isHealthDegraded,
    isResearchDegraded,
    refreshHealth,
  };
}

/**
 * 在 Provider 层持有全局唯一的健康检查查询观察者，仅在浏览器端发起请求。
 * @returns
 */
export function useHealthStatus(): HealthStatusState {
  return useHealthQueryState(true);
}

/**
 * 读取全局健康检查查询结果供界面展示与手动刷新，不因组件挂载而发起新请求。
 * @returns
 */
export function useHealthStatusView(): HealthStatusState {
  return useHealthQueryState(false);
}

/**
 * 内部模型配置查询实现。
 * Provider 以 enableFetch=true 持有唯一观察者；组件视图以 enableFetch=false 只读取缓存，
 * 避免重新展开面板或重开设置时因新观察者挂载而二次请求。
 * @param enableFetch 是否允许该观察者发起查询
 * @returns
 */
function useModelConfigQueryState(enableFetch: boolean): ModelConfigState {
  const { user, authReady } = useAuth();
  const isClient = useIsClient();
  const userId = user?.id ?? null;

  const modelConfigQuery = useQuery({
    queryKey: queryKeys.modelConfig(userId),
    queryFn: ({ signal }) => fetchModelConfig(signal),
    enabled: enableFetch && isClient && authReady && userId !== null,
    staleTime: 5 * 60 * 1000,
  });

  const modelConfig = user ? (modelConfigQuery.data ?? null) : null;
  return { modelConfig, hasModelConfig: modelConfig !== null };
}

/**
 * 在 Provider 层持有当前登录用户模型配置的唯一查询观察者；未登录时不发请求。
 * @returns
 */
export function useModelConfigState(): ModelConfigState {
  return useModelConfigQueryState(true);
}

/**
 * 读取全局模型配置查询结果供界面展示，不因组件挂载而发起新请求。
 * @returns
 */
export function useModelConfigView(): ModelConfigState {
  return useModelConfigQueryState(false);
}

/**
 * 内部会话列表查询实现。
 * Provider 以 enableFetch=true 持有唯一观察者；组件视图以 enableFetch=false 只读取缓存，
 * 避免对话面板或路由组件重新挂载时因新观察者挂载而二次请求。
 * @param enableFetch 是否允许该观察者发起查询
 * @returns
 */
function useSessionListQueryState(enableFetch: boolean): SessionListState {
  const { user, authReady } = useAuth();
  const isClient = useIsClient();
  const userId = user?.id ?? null;

  const sessionsQuery = useQuery({
    queryKey: queryKeys.sessions(userId),
    queryFn: ({ signal }) => fetchSessions(signal),
    enabled: enableFetch && isClient && authReady && userId !== null,
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
  });

  const sessions = user ? (sessionsQuery.data ?? EMPTY_SESSIONS) : EMPTY_SESSIONS;
  const sessionsLoaded = Boolean(user) && (sessionsQuery.isSuccess || sessionsQuery.isError);
  return { sessions, sessionsLoaded, isSuccess: sessionsQuery.isSuccess };
}

/**
 * 在 Provider 层持有当前登录用户会话列表的唯一查询观察者；未登录时不发请求。
 * @returns
 */
export function useSessionListState(): SessionListState {
  return useSessionListQueryState(true);
}

/**
 * 读取全局会话列表查询结果供侧栏、对话与路由展示，不因组件挂载而发起新请求。
 * @returns
 */
export function useSessionListView(): SessionListState {
  return useSessionListQueryState(false);
}
