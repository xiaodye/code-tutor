import type { StageTab } from '@code-tutor/shared';
import { Tabs } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Code2, FlaskConical, Network } from 'lucide-react';
import type { ReactNode } from 'react';
import { ChatPanel } from './ChatPanel';
import { TopBar } from './TopBar';

const STAGE_ROUTES: Record<StageTab, '/' | '/source' | '/memory'> = {
  lab: '/',
  source: '/source',
  memory: '/memory',
};

function pathnameToTab(pathname: string): StageTab {
  if (pathname.startsWith('/source')) return 'source';
  if (pathname.startsWith('/memory')) return 'memory';
  return 'lab';
}

export function WorkbenchLayout({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const activeTab = pathnameToTab(pathname);

  const handleTabChange = (key: string | number) => {
    const nextTab = String(key) as StageTab;
    const targetRoute = STAGE_ROUTES[nextTab] ?? '/';
    void navigate({ to: targetRoute });
  };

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
            <Tabs
              selectedKey={activeTab}
              onSelectionChange={handleTabChange}
              aria-label="学习舞台视图切换"
            >
              <Tabs.ListContainer>
                <Tabs.List className="flex items-center gap-1 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-0.5">
                  <Tabs.Tab
                    id="lab"
                    data-testid="stage-tab-lab"
                    className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[var(--ct-text-2)] data-[selected=true]:text-[var(--ct-text)]"
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    <span>交互课件</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab
                    id="source"
                    data-testid="stage-tab-source"
                    className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[var(--ct-text-2)] data-[selected=true]:text-[var(--ct-text)]"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>源码对照</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab
                    id="memory"
                    data-testid="stage-tab-memory"
                    className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[var(--ct-text-2)] data-[selected=true]:text-[var(--ct-text)]"
                  >
                    <Network className="h-3.5 w-3.5" />
                    <span>记忆图谱</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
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
