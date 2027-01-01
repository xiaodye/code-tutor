import { Button } from '@heroui/react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { AlertTriangle, ArrowLeft, LogIn } from 'lucide-react';
import { useEffect } from 'react';
import { useAuth } from '../../auth/auth-context';
import { LearningStage } from '../../components/LearningStage';
import { useSessionViewState, useWorkbenchActions } from '../../state/workbench-provider';

export const Route = createFileRoute('/_workbench/sessions/$sessionId')({
  component: SessionStageRoute,
});

function SessionStageRoute() {
  const { sessionId } = Route.useParams();
  const { user, authReady, openAuthModal } = useAuth();
  const activeSessionId = useSessionViewState((state) => state.activeSessionId);
  const sessionLoadError = useSessionViewState((state) => state.sessionLoadError);
  const { selectSession, suppressNextAutoRedirect } = useWorkbenchActions();
  const navigate = useNavigate();

  // 已登录时与 URL sessionId 双向同步加载（支持直接打开、刷新与浏览器前进/后退）
  useEffect(() => {
    if (!authReady || !user || !sessionId) return;
    if (activeSessionId === sessionId && sessionLoadError === null) return;
    void selectSession(sessionId);
  }, [activeSessionId, authReady, selectSession, sessionId, sessionLoadError, user]);

  if (!authReady) {
    return null;
  }

  if (!user) {
    return (
      <div
        data-testid="session-auth-gate"
        className="flex h-full flex-col items-center justify-center px-6 text-center"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-(--ct-border) bg-(--ct-surface-2) text-(--ct-accent-ink)">
          <LogIn className="h-5 w-5" strokeWidth={1.5} />
        </div>
        <h2 className="mt-4 text-base font-medium text-(--ct-text)">登录后查看学习会话</h2>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-(--ct-text-2)">
          个人学习会话会保存在你的账号下。你也可以先打开内置示例，免登录体验完整课件。
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Button
            size="sm"
            variant="primary"
            data-testid="session-auth-login-btn"
            onPress={() => openAuthModal('login')}
            className="h-8 gap-2 rounded-lg px-4 text-xs font-medium"
          >
            <LogIn className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>登录 / 注册</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            data-testid="session-auth-demo-btn"
            onPress={() => void navigate({ to: '/app', search: { demo: 'dijkstra' } })}
            className="h-8 rounded-lg px-4 text-xs font-medium"
          >
            先看内置示例
          </Button>
        </div>
      </div>
    );
  }

  if (sessionLoadError === 'not_found') {
    return (
      <div
        data-testid="session-not-found"
        className="flex h-full flex-col items-center justify-center px-6 text-center"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-(--ct-red)/30 bg-(--ct-red-soft) text-(--ct-red)">
          <AlertTriangle className="h-5 w-5" strokeWidth={1.5} />
        </div>
        <h2 className="mt-4 text-base font-medium text-(--ct-text)">未找到该学习会话</h2>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-(--ct-text-2)">
          该会话可能已被删除，或你没有权限访问其他用户的学习记录。
        </p>
        <Button
          size="sm"
          variant="primary"
          data-testid="session-not-found-home-btn"
          onPress={() => {
            suppressNextAutoRedirect();
            void navigate({ to: '/app', replace: true });
          }}
          className="mt-5 h-8 gap-2 rounded-lg px-4 text-xs font-medium"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>返回学习工作台</span>
        </Button>
      </div>
    );
  }

  return <LearningStage />;
}
