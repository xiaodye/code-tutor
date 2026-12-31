import {
  type InteractiveLab,
  InteractiveLabSchema,
  type LearningSession,
  type LessonDocument,
  type LessonSelectionQuote,
  type PublicModelConfig,
  type SandboxEmitMilestoneMessage,
  type SandboxRuntimeErrorMessage,
  type SandboxSyncStateMessage,
  SessionDetailResponseSchema,
  type SaveModelConfigInput,
  type TutorSseEnvelope,
} from '@warm-tutor/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useStore } from 'zustand';
import { useAuth } from '../auth/auth-context';
import {
  consumeSseResponse,
  readActiveTurnResume,
  writeActiveTurnResume,
} from '../chat/sse-client';
import {
  clearModelConfig as clearModelConfigRequest,
  createSession as createSessionRequest,
  deleteSession as deleteSessionRequest,
  fetchSessions,
  renameSession as renameSessionRequest,
  saveModelConfig as saveModelConfigRequest,
} from '../query/api';
import { queryKeys } from '../query/query-keys';
import {
  useHealthStatus,
  useModelConfigState,
  useSessionListState,
} from '../query/use-server-state';
import { useLayoutStore } from './layout-store';
import { usePreferencesHydration } from './preferences-hydration';
import { applyThemeToDocument, useResolvedTheme } from './theme-store';
import { useIsClient } from './use-is-client';
import {
  buildDemoMilestoneReply,
  buildLiveWelcomeMessages,
  formatMilestoneLabel,
  type ChatMessage,
} from './workbench-messages';
import {
  createWorkbenchStore,
  INITIAL_BRIDGE,
  INITIAL_HEALING,
  type WorkbenchStoreApi,
  type WorkbenchStoreState,
} from './workbench-store';
import type { ChatSlice } from './workbench-store/chat-slice';
import type { SessionViewSlice } from './workbench-store/session-view-slice';
import type { StageSlice } from './workbench-store/stage-slice';
import type { WorkbenchUiSlice } from './workbench-store/ui-slice';

/** 工作台异步编排动作：网络、SSE 与多步骤流程，不持有服务端缓存副本 */
export interface WorkbenchActions {
  /** 新建个人会话并进入其实时会话现场（未配置模型时打开设置）；失败返回 null */
  createNewSession: () => Promise<LearningSession | null>;
  /** 开启针对某个知识点的复习会话并发起首轮请求 */
  startTargetedReviewSession: (input: {
    /** 复习主题标题 */
    title: string;
    /** 可选知识分类 */
    category?: string;
    /** 学习者备注 */
    notes?: string;
    /** 近期错因或掌握证据摘要 */
    evidenceSummary?: string;
  }) => Promise<boolean>;
  /** 加载并切换到指定会话详情 */
  selectSession: (sessionId: string) => Promise<'ok' | 'not_found' | 'error'>;
  /** 清空当前个人会话现场并回到无活动会话的实时就绪态 */
  enterEmptyLiveState: () => void;
  /** 标记下一次自动重定向需要被抑制 */
  suppressNextAutoRedirect: () => void;
  /** 读取并清除自动重定向抑制标记 */
  consumeSuppressAutoRedirect: () => boolean;
  /** 重命名指定会话 */
  renameSession: (sessionId: string, nextTitle: string) => Promise<void>;
  /** 删除指定会话，并报告是否删除了当前激活的个人会话 */
  deleteSession: (sessionId: string) => Promise<{ deletedActive: boolean }>;
  /** 保存模型配置并执行既有的会话定位或新建流程 */
  saveModelConfig: (config: SaveModelConfigInput) => Promise<PublicModelConfig>;
  /** 清除模型配置并回到示例态 */
  clearModelConfig: () => Promise<void>;
  /** 发送一条新消息并消费流式回复 */
  sendMessage: (text: string, options?: { selectionQuote?: LessonSelectionQuote }) => Promise<void>;
  /** 将一段对话洞察沉淀到活教材 */
  distillMessageToLesson: (text: string) => Promise<void>;
  /** 中止当前流式回复 */
  stopStreaming: () => Promise<void>;
  /** 处理沙箱运行时错误触发的自动修复 */
  handleSandboxRuntimeError: (err: SandboxRuntimeErrorMessage) => Promise<void>;
  /** 手动重试最近一次失败的课件修复 */
  manualRetryLabHeal: () => Promise<void>;
  /** 重新生成指定交互课件 */
  regenerateLab: (labId: string) => Promise<void>;
  /** 记录一次沙箱画布同步并静默持久化快照 */
  recordSyncState: (msg: SandboxSyncStateMessage) => void;
  /** 记录一次沙箱里程碑事件并触发示例回复或实时回合 */
  recordMilestone: (msg: SandboxEmitMilestoneMessage) => void;
}

const WorkbenchStoreContext = createContext<WorkbenchStoreApi | null>(null);
const WorkbenchActionsContext = createContext<WorkbenchActions | null>(null);

/**
 * 工作台 Provider：按 SSR 请求或客户端挂载各创建一份只驻留内存的运行时 store，
 * 并运行网络、SSE、断线续传与身份切换等生命周期编排。
 * 只通过 context 注入 store 实例与稳定的异步动作集合，不再提供巨型状态对象。
 * @param props 组件属性
 * @returns
 */
export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createWorkbenchStore());
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, authReady } = useAuth();
  const userId = user?.id ?? null;
  const isClient = useIsClient();
  // 健康检查始终过期，必须由 Provider 持有唯一观察者，避免组件挂载时重复请求
  useHealthStatus();
  useModelConfigState();
  const { sessions, isSuccess: sessionsQuerySucceeded } = useSessionListState();

  const theme = useResolvedTheme();
  const preferencesHydrated = usePreferencesHydration();
  useEffect(() => {
    if (!preferencesHydrated) return;
    applyThemeToDocument(theme);
  }, [preferencesHydrated, theme]);

  const activeTurnIdRef = useRef<string | null>(null);
  const streamingSessionIdRef = useRef<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const healInFlightRef = useRef<boolean>(false);
  const autoHealAttemptsForLabRef = useRef<Map<string, number>>(new Map());
  const placeholderLabIdsRef = useRef<Set<string>>(new Set());
  const resumeAttemptedForUserRef = useRef<string | null>(null);
  const suppressAutoRedirectRef = useRef<boolean>(false);

  const updateSessionsCache = useCallback(
    (updater: (previous: LearningSession[]) => LearningSession[]) => {
      if (!userId) return;
      const key = queryKeys.sessions(userId);
      queryClient.setQueryData<LearningSession[]>(key, (previous) => updater(previous ?? []));
      // 以服务器返回的列表与排序为准
      void queryClient.invalidateQueries({ queryKey: key });
    },
    [queryClient, userId],
  );

  const getModelConfig = useCallback((): PublicModelConfig | null => {
    if (!userId) return null;
    return (
      queryClient.getQueryData<PublicModelConfig | null>(queryKeys.modelConfig(userId)) ?? null
    );
  }, [queryClient, userId]);

  const getSessions = useCallback((): LearningSession[] => {
    if (!userId) return [];
    return queryClient.getQueryData<LearningSession[]>(queryKeys.sessions(userId)) ?? [];
  }, [queryClient, userId]);

  const { mutateAsync: createSessionMutate } = useMutation({
    mutationFn: createSessionRequest,
    onSuccess: (created) => {
      updateSessionsCache((previous) => [
        created,
        ...previous.filter((item) => item.id !== created.id),
      ]);
    },
  });

  const { mutateAsync: renameSessionMutate } = useMutation({
    mutationFn: (input: { sessionId: string; title: string }) =>
      renameSessionRequest(input.sessionId, input.title),
    onSuccess: (updated) => {
      updateSessionsCache((previous) =>
        previous.map((item) => (item.id === updated.id ? updated : item)),
      );
    },
  });

  const { mutateAsync: deleteSessionMutate } = useMutation({
    mutationFn: deleteSessionRequest,
    onSuccess: (_result, sessionId) => {
      updateSessionsCache((previous) => previous.filter((item) => item.id !== sessionId));
    },
  });

  const { mutateAsync: saveModelConfigMutate } = useMutation({
    mutationFn: saveModelConfigRequest,
    onSuccess: (saved) => {
      if (!userId) return;
      queryClient.setQueryData(queryKeys.modelConfig(userId), saved);
    },
  });

  const { mutateAsync: clearModelConfigMutate } = useMutation({
    mutationFn: clearModelConfigRequest,
  });

  const cleanupLocalStream = useCallback(() => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    activeTurnIdRef.current = null;
    streamingSessionIdRef.current = null;
    writeActiveTurnResume(null);
    store.getState().setIsStreaming(false);
  }, [store]);

  const refreshSessionsList = useCallback(async (): Promise<LearningSession[]> => {
    const uid = userId;
    if (!uid) return [];
    const key = queryKeys.sessions(uid);
    try {
      await queryClient.invalidateQueries({ queryKey: key });
      return queryClient.getQueryData<LearningSession[]>(key) ?? [];
    } catch {
      return queryClient.getQueryData<LearningSession[]>(key) ?? [];
    }
  }, [queryClient, userId]);

  const loadSessionDetail = useCallback(
    async (sessionId: string): Promise<'ok' | 'not_found' | 'error'> => {
      const res = await fetch(`/api/sessions/${sessionId}`, { credentials: 'include' });
      if (!res.ok) {
        if (res.status === 404) {
          const state = store.getState();
          state.setSessionLoadError('not_found');
          state.setActiveSessionId(null);
          return 'not_found';
        }
        store.getState().setSessionLoadError('error');
        return 'error';
      }
      const s = store.getState();
      s.setSessionLoadError(null);
      const detail = SessionDetailResponseSchema.parse(await res.json());
      s.setActiveSessionKind('live');
      s.setActiveSessionId(detail.session.id);
      s.setSessionLabs(detail.labs);
      s.setSessionLesson(detail.lesson ?? null);
      s.setRecentLessonChange(null);
      s.setPendingSelectionQuote(null);
      const nextLabId = detail.session.activeLabId ?? detail.labs[0]?.id ?? null;
      s.setActiveLabId(nextLabId);
      s.setStageModeDirect(detail.lesson ? 'reading' : nextLabId ? 'lab' : 'reading');
      s.setHealing(INITIAL_HEALING);
      s.setBridge(INITIAL_BRIDGE);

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

      s.setMessages(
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
    [store],
  );

  const ensureLiveSession = useCallback(
    async (cfg: PublicModelConfig): Promise<string> => {
      const s = store.getState();
      if (s.activeSessionId) return s.activeSessionId;
      const created = await createSessionMutate({
        title: '新学习会话',
        modelProvider: cfg.provider,
        modelName: cfg.model,
      });
      store.getState().setActiveSessionKind('live');
      store.getState().setActiveSessionId(created.id);
      return created.id;
    },
    [createSessionMutate, store],
  );

  const handleSseEnvelope = useCallback(
    (assistantMsgId: string, envelope: TutorSseEnvelope) => {
      const { payload } = envelope;
      const s = store.getState();
      const isViewingTargetSession =
        s.activeSessionKind === 'live' && s.activeSessionId === envelope.sessionId;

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
          s.setIsStreaming(false);
        }
        return;
      }

      if (payload.type === 'thinking_delta') {
        s.setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, thinking: `${m.thinking ?? ''}${payload.delta}` } : m,
          ),
        );
      } else if (payload.type === 'text_delta') {
        s.setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, text: `${m.text}${payload.delta}` } : m,
          ),
        );
      } else if (payload.type === 'tool_start') {
        s.setMessages((prev) =>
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
        s.setMessages((prev) =>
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
        s.setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantMsgId) return m;
            const currentSteps = m.researchSteps ?? [];
            const exists = currentSteps.some((step) => step.stepId === nextStep.stepId);
            const updatedSteps = exists
              ? currentSteps.map((step) => (step.stepId === nextStep.stepId ? nextStep : step))
              : [...currentSteps, nextStep];
            return { ...m, researchSteps: updatedSteps };
          }),
        );
      } else if (payload.type === 'lesson_stream_delta') {
        const d = payload.delta;
        useLayoutStore.getState().openStagePanel();
        if (store.getState().stageMode === 'lab') {
          store.getState().setStageModeDirect('reading');
        }
        s.setSessionLesson((prev) => {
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
            const idx = nextSections.findIndex((section) => section.sectionId === d.sectionId);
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
        s.setSessionLesson(payload.lesson);
        s.setRecentLessonChange({
          sectionIds: payload.affectedSectionIds,
          changeKind: payload.changeKind,
          summary: payload.summary,
        });
        useLayoutStore.getState().openStagePanel();
        if (store.getState().stageMode === 'lab') {
          store.getState().setStageModeDirect('reading');
        }
      } else if (payload.type === 'lesson_change_card') {
        const card = payload.card;
        s.setMessages((prev) =>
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
        s.setSessionLabs((prev) => [
          placeholder,
          ...prev.filter((item) => item.id !== placeholder.id),
        ]);
        s.setActiveLabId(placeholder.id);
        s.setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, labId: placeholder.id } : m)),
        );
      } else if (payload.type === 'lab_generated') {
        const lab = payload.lab;
        const replacedPlaceholder = placeholderLabIdsRef.current.delete(lab.id);
        s.setSessionLabs((prev) => [lab, ...prev.filter((item) => item.id !== lab.id)]);
        s.setActiveLabId(lab.id);
        if (!replacedPlaceholder) {
          // 传统直接调用 generate_interactive_lab（非活教材占位）时自动切入实验舞台
          s.setLastAutoSwitchedLabId(lab.id);
          s.setStageModeDirect('lab');
          useLayoutStore.getState().openStagePanel();
        }
        s.setHealing(INITIAL_HEALING);
        autoHealAttemptsForLabRef.current.delete(lab.id);
        s.setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, labId: lab.id } : m)),
        );
      } else if (payload.type === 'lab_updated') {
        const updatedLab = payload.lab;
        s.setSessionLabs((prev) => [
          updatedLab,
          ...prev.filter((item) => item.id !== updatedLab.id),
        ]);
        s.setActiveLabId(updatedLab.id);
        s.setHealing(INITIAL_HEALING);
        autoHealAttemptsForLabRef.current.delete(updatedLab.id);
        s.setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, labId: updatedLab.id } : m)),
        );
      } else if (payload.type === 'lab_healing_status') {
        s.setSessionLabs((prev) =>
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
        s.setTotalTokens((prev) => prev + payload.inputTokens + payload.outputTokens);
      } else if (payload.type === 'turn_completed') {
        writeActiveTurnResume(null);
        activeTurnIdRef.current = null;
        streamingSessionIdRef.current = null;
        s.setIsStreaming(false);
        if (!useLayoutStore.getState().chatOpen) {
          s.setHasUnreadChat(true);
        }
        s.setMessages((prev) =>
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
        s.setIsStreaming(false);
        s.setMessages((prev) =>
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
        s.setIsStreaming(false);
        s.setMessages((prev) =>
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
    [store],
  );

  // 登录态变化时的客户端重置：未登录时清理会话现场并回到只读示例态；登录后确认示例激活态
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (!user) {
        cleanupLocalStream();
        const s = store.getState();
        // 未登录且不在会话路由时，默认内置示例才是真实的当前视图；会话路由则等待登录回跳
        s.setIsDemoViewConfirmed(!window.location.pathname.startsWith('/sessions/'));
        s.resetSessionRuntime({
          mode: 'demo',
          demoId: s.activeSessionKind === 'live' ? 'dijkstra' : s.activeDemo,
        });
        return;
      }
      // 显式携带 ?demo= 时保留示例激活态；否则由会话定位流程决定是否高亮默认示例
      store
        .getState()
        .setIsDemoViewConfirmed(new URLSearchParams(window.location.search).has('demo'));
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, cleanupLocalStream, store, user]);

  // 会话列表成功返回后处理一次断线续传；列表因聚焦或失效重新获取时不得重复触发
  useEffect(() => {
    if (!authReady || !user) {
      resumeAttemptedForUserRef.current = null;
      return;
    }
    if (!isClient || !sessionsQuerySucceeded) return;
    if (resumeAttemptedForUserRef.current === user.id) return;
    resumeAttemptedForUserRef.current = user.id;

    const resume = readActiveTurnResume();
    if (!resume) return;
    if (!sessions.some((item) => item.id === resume.sessionId)) {
      writeActiveTurnResume(null);
      return;
    }

    void (async () => {
      await loadSessionDetail(resume.sessionId);
      const assistantMsgId = `resume-${resume.turnId}`;
      const s = store.getState();
      s.setIsStreaming(true);
      activeTurnIdRef.current = resume.turnId;
      streamingSessionIdRef.current = resume.sessionId;
      s.setMessages((prev) => {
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
      store.getState().setIsStreaming(false);
    })();
  }, [
    authReady,
    handleSseEnvelope,
    isClient,
    loadSessionDetail,
    sessions,
    sessionsQuerySucceeded,
    store,
    user,
  ]);

  const createNewSession = useCallback(async (): Promise<LearningSession | null> => {
    const config = getModelConfig();
    if (!config) {
      store.getState().openSettings('model');
      return null;
    }
    let created: LearningSession;
    try {
      created = await createSessionMutate({
        title: '新学习会话',
        modelProvider: config.provider,
        modelName: config.model,
      });
    } catch {
      return null;
    }
    const s = store.getState();
    s.setSessionLoadError(null);
    s.setActiveSessionKind('live');
    s.setActiveSessionId(created.id);
    s.setSessionLabs([]);
    s.setActiveLabId(null);
    s.setSessionLesson(null);
    s.setRecentLessonChange(null);
    s.setPendingSelectionQuote(null);
    s.setStageModeDirect('reading');
    s.setHealing(INITIAL_HEALING);
    s.setBridge(INITIAL_BRIDGE);
    s.setMessages(buildLiveWelcomeMessages(config, created.id));
    return created;
  }, [createSessionMutate, getModelConfig, store]);

  const selectSession = loadSessionDetail;

  const suppressNextAutoRedirect = useCallback(() => {
    suppressAutoRedirectRef.current = true;
  }, []);

  const consumeSuppressAutoRedirect = useCallback(() => {
    const value = suppressAutoRedirectRef.current;
    suppressAutoRedirectRef.current = false;
    return value;
  }, []);

  const enterEmptyLiveState = useCallback(() => {
    store.getState().resetSessionRuntime({
      mode: 'live-empty',
      modelConfig: getModelConfig(),
    });
  }, [getModelConfig, store]);

  const renameSession = useCallback(
    async (sessionId: string, nextTitle: string) => {
      const trimmed = nextTitle.trim();
      if (!trimmed) return;
      await renameSessionMutate({ sessionId, title: trimmed });
    },
    [renameSessionMutate],
  );

  const deleteSession = useCallback(
    async (sessionId: string): Promise<{ deletedActive: boolean }> => {
      const s = store.getState();
      const deletingActiveLive = s.activeSessionKind === 'live' && s.activeSessionId === sessionId;

      if (streamingSessionIdRef.current === sessionId) {
        cleanupLocalStream();
      }

      await deleteSessionMutate(sessionId);

      if (!deletingActiveLive) {
        return { deletedActive: false };
      }

      // 删除当前激活会话后一律标记抑制自动重定向，由调用方导航回 /
      suppressAutoRedirectRef.current = true;
      enterEmptyLiveState();
      return { deletedActive: true };
    },
    [cleanupLocalStream, deleteSessionMutate, enterEmptyLiveState, store],
  );

  const saveModelConfig = useCallback(
    async (input: SaveModelConfigInput): Promise<PublicModelConfig> => {
      const saved = await saveModelConfigMutate(input);
      store.getState().setActiveSessionKind('live');

      let list: LearningSession[] | null = null;
      const uid = userId;
      if (uid) {
        try {
          list = await queryClient.fetchQuery({
            queryKey: queryKeys.sessions(uid),
            queryFn: ({ signal }) => fetchSessions(signal),
            staleTime: 0,
          });
        } catch {
          // 列表读取失败时仍按既有行为尝试新建会话，下面统一兜底
        }
      }
      if (list?.[0]) {
        try {
          await loadSessionDetail(list[0].id);
          return saved;
        } catch {
          // 详情读取失败时继续走下方兜底
        }
      }
      try {
        const created = await createSessionMutate({
          title: '新学习会话',
          modelProvider: saved.provider,
          modelName: saved.model,
        });
        store.getState().setActiveSessionId(created.id);
      } catch {
        // Fallback cleanly if session endpoints are unavailable.
      }

      const s = store.getState();
      s.setSessionLabs([]);
      s.setActiveLabId(null);
      s.setHealing(INITIAL_HEALING);
      s.setBridge(INITIAL_BRIDGE);
      s.setMessages(buildLiveWelcomeMessages(saved, `${Date.now()}`));
      return saved;
    },
    [createSessionMutate, loadSessionDetail, queryClient, saveModelConfigMutate, store, userId],
  );

  const clearModelConfig = useCallback(async () => {
    try {
      await clearModelConfigMutate();
    } catch {
      // 清除失败时不修改查询缓存与本地会话现场，保持服务器与界面一致
      return;
    }
    const uid = userId;
    if (uid) queryClient.setQueryData(queryKeys.modelConfig(uid), null);
    cleanupLocalStream();
    const s = store.getState();
    const wasLive = s.activeSessionKind === 'live';
    const demoId = wasLive ? 'dijkstra' : s.activeDemo;
    // 先切走会话路由再复位 activeSessionId；否则路由同步 effect 会在同一轮渲染中把会话重新选回
    if (window.location.pathname.startsWith('/sessions/')) {
      await navigate({ to: '/app', search: { demo: demoId }, replace: true });
    }
    s.resetSessionRuntime({ mode: 'demo', demoId });
    if (wasLive) {
      s.setIsDemoViewConfirmed(true);
    }
  }, [cleanupLocalStream, clearModelConfigMutate, queryClient, store, userId, navigate]);

  const runLiveTurn = useCallback(
    async (options: {
      userDisplayText: string;
      message?: string;
      milestone?: SandboxEmitMilestoneMessage;
      selectionQuote?: LessonSelectionQuote;
      sessionIdOverride?: string;
    }) => {
      const config = getModelConfig();
      if (!config) return;
      const sessionId = options.sessionIdOverride ?? (await ensureLiveSession(config));
      const existingState = store.getState();
      existingState.setActiveSessionKind('live');
      existingState.setActiveSessionId(sessionId);
      const existingSession = getSessions().find((item) => item.id === sessionId);
      const shouldSyncTitle =
        !options.sessionIdOverride && (!existingSession || existingSession.title === '新学习会话');

      const userMsgId = `u-${Date.now()}`;
      const assistantMsgId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      existingState.setMessages((prev) => [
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
          tag: `Pi 私教 · ${config.model}`,
          text: '',
          status: 'streaming',
          timestamp: '刚刚',
        },
      ]);

      const controller = new AbortController();
      streamAbortRef.current = controller;
      streamingSessionIdRef.current = sessionId;
      store.getState().setIsStreaming(true);

      await Promise.resolve()
        .then(() => {
          const latest = store.getState();
          const currentActiveLab = latest.sessionLabs.find((lab) => lab.id === latest.activeLabId);
          return fetch(`/api/sessions/${sessionId}/turns`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'text/event-stream',
            },
            body: JSON.stringify({
              ...(options.message ? { message: options.message } : {}),
              ...(latest.bridge.snapshot ? { snapshot: latest.bridge.snapshot } : {}),
              ...(latest.activeLabId ? { labId: latest.activeLabId } : {}),
              ...(currentActiveLab?.sectionId ? { sectionId: currentActiveLab.sectionId } : {}),
              ...(options.selectionQuote ? { selectionQuote: options.selectionQuote } : {}),
              ...(options.milestone
                ? {
                    milestone: {
                      kind: options.milestone.kind,
                      summary: options.milestone.summary,
                      snapshot: options.milestone.snapshot ?? latest.bridge.snapshot ?? undefined,
                    },
                  }
                : {}),
            }),
            signal: controller.signal,
          });
        })
        .then(async (response) => {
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
              store.getState().openSettings('model');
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
        })
        .catch((err) => {
          if (!(err instanceof DOMException && err.name === 'AbortError')) {
            const msg = err instanceof Error ? err.message : '流式连接中断';
            store
              .getState()
              .setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, tag: 'Pi 私教 · 异常', text: `[错误] ${msg}`, status: 'error' }
                    : m,
                ),
              );
          }
        })
        .finally(() => {
          streamAbortRef.current = null;
          streamingSessionIdRef.current = null;
          store.getState().setIsStreaming(false);
          writeActiveTurnResume(null);
        });
    },
    [ensureLiveSession, getModelConfig, getSessions, handleSseEnvelope, refreshSessionsList, store],
  );

  const sendMessage = useCallback(
    async (text: string, options?: { selectionQuote?: LessonSelectionQuote }) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const s = store.getState();
      if (s.activeSessionKind !== 'live' || !getModelConfig()) return;
      const quote = options?.selectionQuote ?? s.pendingSelectionQuote ?? undefined;
      s.setPendingSelectionQuote(null);
      await runLiveTurn({ userDisplayText: trimmed, message: trimmed, selectionQuote: quote });
    },
    [getModelConfig, runLiveTurn, store],
  );

  const distillMessageToLesson = useCallback(
    async (text: string) => {
      const excerpt = text.trim().slice(0, 600);
      const s = store.getState();
      if (!excerpt || s.activeSessionKind !== 'live' || !getModelConfig()) return;
      await runLiveTurn({
        userDisplayText: `请将刚才这条洞察沉淀到右侧活教材的合适章节：${excerpt.slice(0, 80)}${excerpt.length > 80 ? '…' : ''}`,
        message: `请调用 patch_living_textbook 将以下对话洞察整理并局部沉淀到右侧活教材最合适的章节（保留未改动章节）：\n\n${excerpt}`,
      });
    },
    [getModelConfig, runLiveTurn, store],
  );

  const startTargetedReviewSession = useCallback(
    async (input: {
      title: string;
      category?: string;
      notes?: string;
      evidenceSummary?: string;
    }): Promise<boolean> => {
      const config = getModelConfig();
      if (!config) {
        store.getState().openSettings('model');
        return false;
      }

      const sessionTitle = `复习：${input.title}`.slice(0, 120);
      let created: LearningSession;
      try {
        created = await createSessionMutate({
          title: sessionTitle,
          modelProvider: config.provider,
          modelName: config.model,
        });
      } catch {
        return false;
      }
      const s = store.getState();
      s.setActiveSessionKind('live');
      s.setActiveSessionId(created.id);
      s.setSessionLabs([]);
      s.setActiveLabId(null);
      s.setSessionLesson(null);
      s.setRecentLessonChange(null);
      s.setPendingSelectionQuote(null);
      s.setStageModeDirect('reading');
      s.setHealing(INITIAL_HEALING);
      s.setBridge(INITIAL_BRIDGE);
      s.setMessages(buildLiveWelcomeMessages(config, created.id));
      useLayoutStore.getState().setChatOpen(true);
      useLayoutStore.getState().setStageOpen(true);
      s.setHasUnreadChat(false);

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
    [createSessionMutate, getModelConfig, runLiveTurn, store],
  );

  const stopStreaming = useCallback(async () => {
    const turnId = activeTurnIdRef.current;
    if (turnId) {
      await fetch(`/api/turns/${turnId}/abort`, { method: 'POST' }).catch(() => {});
    }
    cleanupLocalStream();
    store.getState().setMessages((prev) =>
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
  }, [cleanupLocalStream, store]);

  const recordSyncState = useCallback(
    (msg: SandboxSyncStateMessage) => {
      const s = store.getState();
      s.setBridge((prev) => ({
        ...prev,
        syncCount: prev.syncCount + 1,
        lastReason: msg.reason ?? 'sync',
        snapshot: msg.snapshot,
      }));

      // 在实时个人会话中将防抖后的画布快照静默持久化到后端课件记录（绝不触发 LLM 对话或未读提醒）
      if (s.activeSessionKind === 'live' && s.activeLabId) {
        void fetch(`/api/labs/${s.activeLabId}/snapshot`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            snapshot: msg.snapshot,
            reason: msg.reason,
          }),
        }).catch(() => {});
      }
    },
    [store],
  );

  const recordMilestone = useCallback(
    (msg: SandboxEmitMilestoneMessage) => {
      const s = store.getState();
      s.setBridge((prev) => ({
        ...prev,
        milestoneCount: prev.milestoneCount + 1,
        lastReason: `milestone:${msg.kind}`,
        snapshot: msg.snapshot ?? prev.snapshot,
      }));

      // 左侧对话区收起时绝不强行弹出挤压画布，仅点亮顶栏对话开关未读提示圆点
      if (!useLayoutStore.getState().chatOpen) {
        s.setHasUnreadChat(true);
      }

      if (s.activeSessionKind === 'live' && getModelConfig()) {
        void runLiveTurn({
          userDisplayText: msg.summary,
          milestone: msg,
        });
        return;
      }

      const reply = buildDemoMilestoneReply(s.activeDemo, msg);
      s.setMessages((prev) => [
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
    [getModelConfig, runLiveTurn, store],
  );

  const executeLabHeal = useCallback(
    async (labId: string, runtimeErr: SandboxRuntimeErrorMessage, manualRetry: boolean) => {
      if (!getModelConfig() || healInFlightRef.current) return;

      const currentAttempts = autoHealAttemptsForLabRef.current.get(labId) ?? 0;
      if (!manualRetry && currentAttempts >= 2) {
        store.getState().setHealing({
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

      store.getState().setHealing({
        status: 'healing',
        attempt: nextAttempt,
        maxAttempts: 2,
        circuitBroken: false,
        message: manualRetry
          ? '正在手动重试修复课件...'
          : `正在自动修复课件（第 ${nextAttempt} / 2 次）...`,
        lastRuntimeError: runtimeErr,
      });

      await fetch(`/api/labs/${labId}/heal`, {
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
      })
        .then(async (res) => {
          if (res.status === 400) {
            const errBody = (await res
              .clone()
              .json()
              .catch(() => null)) as { code?: string } | null;
            if (errBody?.code === 'MODEL_CONFIG_REQUIRED') {
              store.getState().openSettings('model');
              store.getState().setHealing(INITIAL_HEALING);
              return;
            }
          }

          const contentType = res.headers.get('content-type') ?? '';
          if (contentType.includes('text/event-stream')) {
            await consumeSseResponse(res, (envelope) => {
              const payload = envelope.payload;
              if (payload.type === 'lab_healed') {
                const healedLab = payload.lab;
                store
                  .getState()
                  .setSessionLabs((prev) =>
                    prev.map((item) => (item.id === healedLab.id ? healedLab : item)),
                  );
              } else if (payload.type === 'lab_healing_status') {
                store.getState().setHealing((prev) => ({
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
              store
                .getState()
                .setSessionLabs((prev) =>
                  prev.map((item) => (item.id === updatedLab.id ? updatedLab : item)),
                );
            }
            store.getState().setHealing({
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
        })
        .catch((err) => {
          store.getState().setHealing({
            status: 'failed',
            attempt: nextAttempt,
            maxAttempts: 2,
            circuitBroken: !manualRetry && nextAttempt >= 2,
            message: err instanceof Error ? err.message : '课件自动修复请求失败',
            lastRuntimeError: runtimeErr,
          });
        })
        .finally(() => {
          healInFlightRef.current = false;
        });
    },
    [getModelConfig, store],
  );

  const handleSandboxRuntimeError = useCallback(
    async (err: SandboxRuntimeErrorMessage) => {
      const s = store.getState();
      if (s.activeSessionKind !== 'live' || !s.activeLabId) return;
      await executeLabHeal(s.activeLabId, err, false);
    },
    [executeLabHeal, store],
  );

  const manualRetryLabHeal = useCallback(async () => {
    const s = store.getState();
    if (!s.activeLabId || !s.healing.lastRuntimeError) return;
    await executeLabHeal(s.activeLabId, s.healing.lastRuntimeError, true);
  }, [executeLabHeal, store]);

  const regenerateLab = useCallback(
    async (labId: string) => {
      if (!getModelConfig()) {
        store.getState().openSettings('model');
        return;
      }
      const s = store.getState();
      s.setRegeneratingLabId(labId);
      s.setActiveLabId(labId);
      s.setHealing(INITIAL_HEALING);
      s.setSessionLabs((prev) =>
        prev.map((item) =>
          item.id === labId ? { ...item, status: 'generating', html: '', lastError: null } : item,
        ),
      );
      const markRegenerateFailed = (message: string) => {
        store
          .getState()
          .setSessionLabs((prev) =>
            prev.map((item) =>
              item.id === labId
                ? { ...item, status: 'failed', html: '', lastError: message }
                : item,
            ),
          );
      };

      await fetch(`/api/labs/${labId}/regenerate`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
        .then(async (res) => {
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
            store.getState().openSettings('model');
            return;
          }
          if (res.ok) {
            const regenerated = InteractiveLabSchema.parse(body);
            store
              .getState()
              .setSessionLabs((prev) =>
                prev.map((item) => (item.id === regenerated.id ? regenerated : item)),
              );
            store.getState().setActiveLabId(regenerated.id);
            store.getState().setStageModeDirect('lab');
            useLayoutStore.getState().openStagePanel();
            autoHealAttemptsForLabRef.current.delete(regenerated.id);
            return;
          }

          const errBody =
            body && typeof body === 'object' ? (body as { lab?: unknown; message?: string }) : null;
          const parsedFailedLab = errBody?.lab ? InteractiveLabSchema.safeParse(errBody.lab) : null;
          if (parsedFailedLab?.success) {
            store
              .getState()
              .setSessionLabs((prev) =>
                prev.map((item) =>
                  item.id === parsedFailedLab.data.id ? parsedFailedLab.data : item,
                ),
              );
          } else {
            markRegenerateFailed(
              errBody?.message ?? `交互式课件重新生成失败（HTTP ${res.status}）`,
            );
          }
        })
        .catch((err) => {
          markRegenerateFailed(err instanceof Error ? err.message : '交互式课件重新生成请求失败');
        })
        .finally(() => {
          const latest = store.getState();
          if (latest.regeneratingLabId === labId) {
            latest.setRegeneratingLabId(null);
          }
        });
    },
    [getModelConfig, store],
  );

  const actions = useMemo<WorkbenchActions>(
    () => ({
      createNewSession,
      startTargetedReviewSession,
      selectSession,
      enterEmptyLiveState,
      suppressNextAutoRedirect,
      consumeSuppressAutoRedirect,
      renameSession,
      deleteSession,
      saveModelConfig,
      clearModelConfig,
      sendMessage,
      distillMessageToLesson,
      stopStreaming,
      handleSandboxRuntimeError,
      manualRetryLabHeal,
      regenerateLab,
      recordSyncState,
      recordMilestone,
    }),
    [
      clearModelConfig,
      consumeSuppressAutoRedirect,
      createNewSession,
      deleteSession,
      distillMessageToLesson,
      enterEmptyLiveState,
      handleSandboxRuntimeError,
      manualRetryLabHeal,
      recordMilestone,
      recordSyncState,
      regenerateLab,
      renameSession,
      saveModelConfig,
      selectSession,
      sendMessage,
      startTargetedReviewSession,
      stopStreaming,
      suppressNextAutoRedirect,
    ],
  );

  return (
    <WorkbenchStoreContext.Provider value={store}>
      <WorkbenchActionsContext.Provider value={actions}>
        {children}
      </WorkbenchActionsContext.Provider>
    </WorkbenchStoreContext.Provider>
  );
}

function useWorkbenchStoreInstance(): WorkbenchStoreApi {
  const store = useContext(WorkbenchStoreContext);
  if (!store) {
    throw new Error('useWorkbenchState must be used inside WorkbenchProvider');
  }
  return store;
}

/**
 * 以窄选择器订阅工作台运行时 store；返回对象或数组时请配合浅比较使用，避免无谓重渲染。
 * @param selector 从运行时状态中选择组件真正使用的字段
 * @returns
 */
export function useWorkbenchState<T>(selector: (state: WorkbenchStoreState) => T): T {
  return useStore(useWorkbenchStoreInstance(), selector);
}

/**
 * 订阅会话视图切片（当前会话来源、示例选择、舞台模式与划词引用）。
 * @param selector 从会话视图切片中选择字段
 * @returns
 */
export function useSessionViewState<T>(selector: (state: SessionViewSlice) => T): T {
  return useWorkbenchState(selector);
}

/**
 * 订阅对话切片（消息流、流式状态、累计 Token 与未读提示）。
 * @param selector 从对话切片中选择字段
 * @returns
 */
export function useChatState<T>(selector: (state: ChatSlice) => T): T {
  return useWorkbenchState(selector);
}

/**
 * 订阅课件与教材切片（交互课件、活教材、自愈与桥接遥测）。
 * @param selector 从课件与教材切片中选择字段
 * @returns
 */
export function useStageState<T>(selector: (state: StageSlice) => T): T {
  return useWorkbenchState(selector);
}

/**
 * 订阅工作台界面切片（窄屏会话抽屉与设置弹窗）。
 * @param selector 从工作台界面切片中选择字段
 * @returns
 */
export function useWorkbenchUiState<T>(selector: (state: WorkbenchUiSlice) => T): T {
  return useWorkbenchState(selector);
}

/**
 * 读取工作台异步编排动作（网络、SSE 与多步骤流程）。
 * @returns
 */
export function useWorkbenchActions(): WorkbenchActions {
  const actions = useContext(WorkbenchActionsContext);
  if (!actions) {
    throw new Error('useWorkbenchActions must be used inside WorkbenchProvider');
  }
  return actions;
}

/**
 * 根据当前会话课件列表与选中课件 ID 派生当前活动课件（不重复存储派生值）。
 * @returns
 */
export function useActiveLab(): InteractiveLab | null {
  const store = useWorkbenchStoreInstance();
  const sessionLabs = useStore(store, (state) => state.sessionLabs);
  const activeLabId = useStore(store, (state) => state.activeLabId);
  return useMemo(
    () => sessionLabs.find((lab) => lab.id === activeLabId) ?? null,
    [activeLabId, sessionLabs],
  );
}
