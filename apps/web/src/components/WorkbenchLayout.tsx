import type { StageTab } from '@code-tutor/shared';
import { Button, Tabs } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Code2, FlaskConical, Network, PanelRightClose } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useWorkbench } from '../state/workbench-context';
import { ChatPanel } from './ChatPanel';
import { SessionSidebar } from './SessionSidebar';
import { TopBar } from './TopBar';

interface StageTabDefinition {
  id: StageTab;
  label: string;
  to: '/' | '/source' | '/memory';
  icon: typeof FlaskConical;
}

const STAGE_TABS: StageTabDefinition[] = [
  { id: 'lab', label: '交互课件', to: '/', icon: FlaskConical },
  { id: 'source', label: '源码对照', to: '/source', icon: Code2 },
  { id: 'memory', label: '记忆图谱', to: '/memory', icon: Network },
];

function pathnameToTab(pathname: string): StageTab {
  if (pathname.startsWith('/source')) return 'source';
  if (pathname.startsWith('/memory')) return 'memory';
  return 'lab';
}

export function WorkbenchLayout({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeTab = pathnameToTab(pathname);
  const navigate = useNavigate();
  const {
    layout,
    toggleStagePanel,
    canCollapseStage,
    lastAutoSwitchedLabId,
    clearAutoSwitchSignal,
  } = useWorkbench();

  // 收到后端 SSE lab_generated 事件时，自动将右侧舞台平滑切换至「交互课件」标签页
  useEffect(() => {
    if (!lastAutoSwitchedLabId) return;
    clearAutoSwitchSignal();
    if (pathname !== '/') {
      void navigate({ to: '/' });
    }
  }, [clearAutoSwitchSignal, lastAutoSwitchedLabId, navigate, pathname]);

  const workspaceGridClass =
    layout.chatOpen && layout.stageOpen
      ? layout.sidebarOpen
        ? 'grid-cols-1 md:grid-cols-[minmax(280px,31%)_1fr]'
        : 'grid-cols-1 md:grid-cols-[minmax(320px,40%)_1fr]'
      : 'grid-cols-1';

  return (
    <div
      data-testid="workbench-root"
      className="flex h-screen w-full flex-col overflow-hidden bg-[var(--ct-bg)] text-[var(--ct-text)]"
    >
      <TopBar />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {layout.sidebarOpen ? <SessionSidebar /> : null}

        <div className={`grid min-h-0 min-w-0 flex-1 ${workspaceGridClass}`}>
          {layout.chatOpen ? <ChatPanel /> : null}

          {layout.stageOpen ? (
            <section
              aria-label="右侧动态学习舞台"
              data-testid="stage-panel"
              className="flex min-h-0 min-w-0 flex-col bg-[var(--ct-bg)]"
            >
              <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ct-border)] bg-[var(--ct-surface)] px-4">
                <Tabs selectedKey={activeTab} aria-label="学习舞台视图切换">
                  <Tabs.ListContainer>
                    <Tabs.List className="flex items-center gap-0.5 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-bg)] p-0.5">
                      {STAGE_TABS.map((tab) => {
                        const Icon = tab.icon;
                        return (
                          <Tabs.Tab
                            key={tab.id}
                            id={tab.id}
                            href={tab.to}
                            data-testid={`stage-tab-${tab.id}`}
                            className="flex h-7 items-center gap-2 rounded-[6px] px-3 text-xs font-medium text-[var(--ct-text-2)] data-[selected=true]:text-[var(--ct-text)]"
                          >
                            <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                            <span>{tab.label}</span>
                            <Tabs.Indicator />
                          </Tabs.Tab>
                        );
                      })}
                    </Tabs.List>
                  </Tabs.ListContainer>
                </Tabs>

                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  data-testid="collapse-stage-btn"
                  aria-label="收起学习舞台"
                  isDisabled={!canCollapseStage}
                  onPress={toggleStagePanel}
                  className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
                >
                  <PanelRightClose className="h-4 w-4" strokeWidth={1.5} />
                </Button>
              </div>

              <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}
