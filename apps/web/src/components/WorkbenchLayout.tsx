import type { StageTab } from '@code-tutor/shared';
import { Button, Tabs } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { FlaskConical, Network, PanelLeft, PanelLeftOpen, PanelRightClose } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useSplitResizer } from '../state/use-split-resizer';
import { useWorkbench } from '../state/workbench-context';
import { ChatPanel } from './ChatPanel';
import { SessionSidebar } from './SessionSidebar';
import { SettingsModal } from './SettingsModal';

interface StageTabDefinition {
  id: StageTab;
  label: string;
  to: '/' | '/memory';
  icon: typeof FlaskConical;
}

const STAGE_TABS: StageTabDefinition[] = [
  { id: 'lab', label: '交互课件', to: '/', icon: FlaskConical },
  { id: 'memory', label: '记忆图谱', to: '/memory', icon: Network },
];

function pathnameToTab(pathname: string): StageTab {
  if (pathname.startsWith('/memory')) return 'memory';
  return 'lab';
}

export function WorkbenchLayout({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeTab = pathnameToTab(pathname);
  const activeTabDef = STAGE_TABS.find((t) => t.id === activeTab) ?? STAGE_TABS[0];
  const navigate = useNavigate();
  const {
    layout,
    isCompact,
    setCompactDrawerOpen,
    toggleChatPanel,
    toggleStagePanel,
    setChatWidthRatio,
    resetChatWidthRatio,
    canCollapseStage,
    hasUnreadChat,
    lastAutoSwitchedLabId,
    clearAutoSwitchSignal,
    isSettingsOpen,
    closeSettings,
  } = useWorkbench();

  // 收到后端 SSE lab_generated 事件时，自动将右侧舞台平滑切换至「交互课件」标签页
  useEffect(() => {
    if (!lastAutoSwitchedLabId) return;
    clearAutoSwitchSignal();
    if (pathname !== '/') {
      void navigate({ to: '/' });
    }
  }, [clearAutoSwitchSignal, lastAutoSwitchedLabId, navigate, pathname]);

  const isDesktopDualSplit = !isCompact && layout.chatOpen && layout.stageOpen;
  const { containerRef, clampedChatRatio, isDragging, resizerHandlers } = useSplitResizer({
    enabled: isDesktopDualSplit,
    ratio: layout.chatWidthRatio,
    onCommitRatio: setChatWidthRatio,
    onResetRatio: resetChatWidthRatio,
  });

  return (
    <div
      data-testid="workbench-root"
      className="flex h-screen w-full overflow-hidden bg-[var(--ct-bg)] text-[var(--ct-text)]"
    >
      <SessionSidebar />

      <main
        ref={containerRef}
        data-testid="workspace-split-container"
        data-dragging={isDragging ? 'true' : 'false'}
        className={`relative flex min-h-0 min-w-0 flex-1 overflow-hidden ${
          isCompact ? 'flex-col' : 'flex-row'
        } ${isDragging ? 'select-none' : ''}`}
      >
        {layout.chatOpen ? (
          <ChatPanel
            activeStageLabel={activeTabDef.label}
            widthStyle={isDesktopDualSplit ? `${clampedChatRatio * 100}%` : undefined}
            isCompact={isCompact}
          />
        ) : null}

        {isDesktopDualSplit ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="调整对话区与学习舞台宽度"
            data-testid="split-resizer"
            title="拖动调整宽度，双击恢复默认比例"
            className="group relative z-20 -mx-1 flex w-2 shrink-0 cursor-col-resize items-stretch justify-center select-none touch-none"
            {...resizerHandlers}
          >
            <span
              aria-hidden="true"
              className={`h-full transition-colors ${
                isDragging
                  ? 'w-0.5 bg-[var(--ct-accent)]'
                  : 'w-px bg-[var(--ct-border)] group-hover:w-0.5 group-hover:bg-[var(--ct-accent)]'
              }`}
            />
          </div>
        ) : null}

        {layout.stageOpen ? (
          <section
            aria-label="右侧动态学习舞台"
            data-testid="stage-panel"
            className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ct-bg)]"
          >
            <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ct-border)] bg-[var(--ct-surface)] px-3">
              <div className="flex min-w-0 items-center gap-2">
                {isCompact && !layout.chatOpen ? (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    data-testid="compact-open-sidebar-btn"
                    aria-label="展开侧边栏"
                    onPress={() => setCompactDrawerOpen(true)}
                    className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)] md:hidden"
                  >
                    <PanelLeft className="h-4 w-4" strokeWidth={1.5} />
                  </Button>
                ) : null}

                {!layout.chatOpen ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="expand-chat-btn"
                      aria-label="展开对话"
                      onPress={toggleChatPanel}
                      className="relative h-7 shrink-0 gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
                    >
                      <PanelLeftOpen className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>展开对话</span>
                      {hasUnreadChat ? (
                        <span
                          data-testid="chat-unread-dot"
                          aria-label="有未读私教消息"
                          className="h-2 w-2 rounded-full bg-[var(--ct-accent-ink)]"
                        />
                      ) : null}
                    </Button>
                    <span aria-hidden="true" className="h-4 w-px bg-[var(--ct-border)]" />
                  </>
                ) : null}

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
              </div>

              {canCollapseStage ? (
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  data-testid="collapse-stage-btn"
                  aria-label="收起学习舞台"
                  onPress={toggleStagePanel}
                  className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
                >
                  <PanelRightClose className="h-4 w-4" strokeWidth={1.5} />
                </Button>
              ) : null}
            </div>

            <div
              className={`min-h-0 flex-1 overflow-hidden ${isDragging ? 'pointer-events-none' : ''}`}
            >
              {children}
            </div>
          </section>
        ) : null}
      </main>

      <SettingsModal isOpen={isSettingsOpen} onClose={closeSettings} />
    </div>
  );
}
