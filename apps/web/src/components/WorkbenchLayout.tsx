import type { StageTab } from '@code-tutor/shared';
import { Tabs } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Code2, FlaskConical, Network } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useWorkbench } from '../state/workbench-context';
import { ChatPanel } from './ChatPanel';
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
  const { lastAutoSwitchedLabId, clearAutoSwitchSignal } = useWorkbench();

  // 收到后端 SSE lab_generated 事件时，自动将右侧舞台平滑切换至「交互课件」标签页
  useEffect(() => {
    if (!lastAutoSwitchedLabId) return;
    clearAutoSwitchSignal();
    if (pathname !== '/') {
      void navigate({ to: '/' });
    }
  }, [clearAutoSwitchSignal, lastAutoSwitchedLabId, navigate, pathname]);

  return (
    <div
      data-testid="workbench-root"
      className="flex h-screen w-full flex-col overflow-hidden bg-[var(--ct-bg)] text-[var(--ct-text)]"
    >
      <TopBar />

      <main className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(320px,40%)_1fr]">
        <ChatPanel />

        <section
          aria-label="右侧动态学习舞台"
          data-testid="stage-panel"
          className="flex min-h-0 min-w-0 flex-col bg-[var(--ct-bg)]"
        >
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--ct-border)] bg-[var(--ct-surface)] px-3.5">
            <Tabs selectedKey={activeTab} aria-label="学习舞台视图切换">
              <Tabs.ListContainer>
                <Tabs.List className="flex items-center gap-1 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-0.5">
                  {STAGE_TABS.map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <Tabs.Tab
                        key={tab.id}
                        id={tab.id}
                        href={tab.to}
                        data-testid={`stage-tab-${tab.id}`}
                        className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[var(--ct-text-2)] data-[selected=true]:text-[var(--ct-text)]"
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{tab.label}</span>
                        <Tabs.Indicator />
                      </Tabs.Tab>
                    );
                  })}
                </Tabs.List>
              </Tabs.ListContainer>
            </Tabs>

            <span className="hidden font-mono text-[11px] text-[var(--ct-text-3)] lg:inline">
              Split Stage · 40 / 60
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-auto p-4">{children}</div>
        </section>
      </main>
    </div>
  );
}
