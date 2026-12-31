import { DemoIdSchema } from '@code-tutor/shared';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuth } from '../auth/auth-context';
import { useSessionListView } from '../query/use-server-state';
import { useSessionViewState, useWorkbenchActions } from '../state/workbench-provider';
import { LearningStage } from './LearningStage';

/** 工作台入口路由的查询参数 */
export interface WorkbenchEntrySearch {
  /** 显式指定要直达的内置示例标识 */
  demo?: string;
}

/**
 * 校验并提取工作台入口路由的查询参数。
 * @param search 路由原始查询参数
 * @returns
 */
export function validateWorkbenchSearch(search: Record<string, unknown>): WorkbenchEntrySearch {
  return {
    demo: typeof search.demo === 'string' ? search.demo : undefined,
  };
}

/**
 * 学习工作台入口视图：承载访客内置示例体验、显式 Demo 定位与登录后最近会话自动跳转。
 * @param props 组件属性
 * @returns
 */
export function WorkbenchEntry({ demo }: WorkbenchEntrySearch) {
  const { user, authReady } = useAuth();
  const { sessions, sessionsLoaded } = useSessionListView();
  const { activeDemo, selectDemoSession } = useSessionViewState(
    useShallow((state) => ({
      activeDemo: state.activeDemo,
      selectDemoSession: state.selectDemoSession,
    })),
  );
  const { enterEmptyLiveState, consumeSuppressAutoRedirect } = useWorkbenchActions();
  const navigate = useNavigate();
  const handledAutoRedirectRef = useRef(false);

  // 显式携带 ?demo=<id> 时切换至对应只读内置示例且豁免自动跳转
  useEffect(() => {
    if (!demo || demo === 'diagnostics') return;
    const parsed = DemoIdSchema.safeParse(demo);
    if (parsed.success && parsed.data !== activeDemo) {
      selectDemoSession(parsed.data);
    }
  }, [activeDemo, demo, selectDemoSession]);

  // 已登录直访工作台入口（未携带 ?demo=）：若有历史会话则自动定位到最新 /sessions/$sessionId；
  // 若刚从「删除当前会话」跳转回来，则抑制当次自动跳转并停留在空态。
  useEffect(() => {
    if (!authReady || !user || demo) return;
    if (!sessionsLoaded) return;

    if (consumeSuppressAutoRedirect()) {
      handledAutoRedirectRef.current = true;
      enterEmptyLiveState();
      return;
    }

    if (handledAutoRedirectRef.current) return;
    if (sessions.length > 0 && sessions[0]) {
      handledAutoRedirectRef.current = true;
      void navigate({
        to: '/sessions/$sessionId',
        params: { sessionId: sessions[0].id },
        replace: true,
      });
    }
  }, [
    authReady,
    consumeSuppressAutoRedirect,
    demo,
    enterEmptyLiveState,
    navigate,
    sessions,
    sessionsLoaded,
    user,
  ]);

  // 登出后允许下次登录重新执行首屏定位
  useEffect(() => {
    if (!user) {
      handledAutoRedirectRef.current = false;
    }
  }, [user]);

  return <LearningStage demo={demo} />;
}
