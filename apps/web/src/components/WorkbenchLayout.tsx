import type { LessonStageMode } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  ArrowLeft,
  BookOpen,
  FlaskConical,
  ListTree,
  Network,
  PanelLeft,
  PanelLeftOpen,
  PanelRightClose,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getDemoLesson } from '../demos/demo-lessons';
import { useIsCompact, useLayoutStore } from '../state/layout-store';
import { useSplitResizer } from '../state/use-split-resizer';
import {
  useActiveLab,
  useChatState,
  useSessionViewState,
  useStageState,
  useWorkbenchUiState,
} from '../state/workbench-provider';
import { ChatPanel } from './ChatPanel';
import { SessionSidebar } from './SessionSidebar';
import { SettingsModal } from './SettingsModal';

interface StageModeOption {
  id: LessonStageMode;
  label: string;
  icon: typeof BookOpen;
}

const STAGE_MODE_OPTIONS: StageModeOption[] = [
  { id: 'reading', label: '活教材', icon: BookOpen },
  { id: 'lab', label: '交互式课件', icon: FlaskConical },
];

export function WorkbenchLayout({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isLoginRoute = pathname === '/login';
  const isMemoryRoute = pathname.startsWith('/memory');
  const navigate = useNavigate();
  const {
    chatOpen,
    stageOpen,
    chatWidthRatio,
    setChatWidthRatio,
    resetChatWidthRatio,
    toggleStagePanel,
  } = useLayoutStore(
    useShallow((state) => ({
      chatOpen: state.chatOpen,
      stageOpen: state.stageOpen,
      chatWidthRatio: state.chatWidthRatio,
      setChatWidthRatio: state.setChatWidthRatio,
      resetChatWidthRatio: state.resetChatWidthRatio,
      toggleStagePanel: state.toggleStagePanel,
    })),
  );
  const { toggleChatPanel, hasUnreadChat: hasUnreadChatState } = useChatState(
    useShallow((state) => ({
      toggleChatPanel: state.toggleChatPanel,
      hasUnreadChat: state.hasUnreadChat,
    })),
  );
  const { setCompactDrawerOpen, isSettingsOpen, closeSettings } = useWorkbenchUiState(
    useShallow((state) => ({
      setCompactDrawerOpen: state.setCompactDrawerOpen,
      isSettingsOpen: state.isSettingsOpen,
      closeSettings: state.closeSettings,
    })),
  );
  const {
    activeSessionKind,
    activeSessionId,
    activeDemo,
    stageMode,
    setStageMode,
    lessonTocOpen,
    setLessonTocOpen,
    requestScrollToSection,
  } = useSessionViewState(
    useShallow((state) => ({
      activeSessionKind: state.activeSessionKind,
      activeSessionId: state.activeSessionId,
      activeDemo: state.activeDemo,
      stageMode: state.stageMode,
      setStageMode: state.setStageMode,
      lessonTocOpen: state.lessonTocOpen,
      setLessonTocOpen: state.setLessonTocOpen,
      requestScrollToSection: state.requestScrollToSection,
    })),
  );
  const { sessionLesson, lastAutoSwitchedLabId, clearAutoSwitchSignal } = useStageState(
    useShallow((state) => ({
      sessionLesson: state.sessionLesson,
      lastAutoSwitchedLabId: state.lastAutoSwitchedLabId,
      clearAutoSwitchSignal: state.clearAutoSwitchSignal,
    })),
  );
  const activeLab = useActiveLab();
  const isCompact = useIsCompact();
  const hasUnreadChat = !chatOpen && hasUnreadChatState;
  const canCollapseStage = chatOpen;

  // 收到后端 SSE lab_generated 事件时，自动将右侧舞台切换回对应会话路由
  useEffect(() => {
    if (!lastAutoSwitchedLabId) return;
    clearAutoSwitchSignal();
    if (activeSessionId) {
      const target = `/sessions/${activeSessionId}`;
      if (pathname !== target) {
        void navigate({ to: '/sessions/$sessionId', params: { sessionId: activeSessionId } });
      }
      return;
    }
    if (pathname !== '/' && pathname !== '/app') {
      void navigate({ to: '/' });
    }
  }, [activeSessionId, clearAutoSwitchSignal, lastAutoSwitchedLabId, navigate, pathname]);

  const hasAvailableLab = activeSessionKind === 'demo' || Boolean(activeLab);
  const demoLesson = getDemoLesson(activeDemo);
  const activeLesson = activeSessionKind === 'demo' ? demoLesson.document : sessionLesson;
  const activeLabSectionId =
    activeSessionKind === 'demo' ? demoLesson.labSectionId : (activeLab?.sectionId ?? null);
  const activeLabSectionIndex =
    activeLabSectionId && activeLesson
      ? activeLesson.sections.findIndex((s) => s.sectionId === activeLabSectionId)
      : -1;

  const isDesktopDualSplit = !isCompact && chatOpen && stageOpen;
  const { containerRef, clampedChatRatio, isDragging, resizerHandlers } = useSplitResizer({
    enabled: isDesktopDualSplit,
    ratio: chatWidthRatio,
    onCommitRatio: setChatWidthRatio,
    onResetRatio: resetChatWidthRatio,
  });

  const activeStageLabel = isMemoryRoute ? '记忆图谱' : '活教材';

  if (isLoginRoute) {
    return (
      <div
        data-testid="login-layout-root"
        className="flex h-screen w-full overflow-hidden bg-(--ct-bg) text-(--ct-text)"
      >
        {children}
      </div>
    );
  }

  return (
    <div
      data-testid="workbench-root"
      className="flex h-screen w-full overflow-hidden bg-(--ct-bg) text-(--ct-text)"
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
        {chatOpen ? (
          <ChatPanel
            activeStageLabel={activeStageLabel}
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
                  ? 'w-0.5 bg-(--ct-accent)'
                  : 'w-px bg-(--ct-border) group-hover:w-0.5 group-hover:bg-(--ct-accent)'
              }`}
            />
          </div>
        ) : null}

        {stageOpen ? (
          <section
            aria-label={isMemoryRoute ? '全局记忆图谱视图' : '活教材学习舞台'}
            data-testid="stage-panel"
            className="flex min-h-0 min-w-0 flex-1 flex-col bg-(--ct-bg)"
          >
            <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-(--ct-border) bg-(--ct-surface) px-3">
              <div className="flex min-w-0 items-center gap-2">
                {isCompact && !chatOpen ? (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    data-testid="compact-open-sidebar-btn"
                    aria-label="展开侧边栏"
                    onPress={() => setCompactDrawerOpen(true)}
                    className="h-7 w-7 shrink-0 rounded-lg text-(--ct-text-2) hover:text-(--ct-text) md:hidden"
                  >
                    <PanelLeft className="h-4 w-4" strokeWidth={1.5} />
                  </Button>
                ) : null}

                {!chatOpen ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="expand-chat-btn"
                      aria-label="展开对话"
                      onPress={toggleChatPanel}
                      className="relative h-7 shrink-0 gap-1.5 rounded-lg px-2 text-xs font-medium text-(--ct-text-2) hover:text-(--ct-text)"
                    >
                      <PanelLeftOpen className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>展开对话</span>
                      {hasUnreadChat ? (
                        <span
                          data-testid="chat-unread-dot"
                          aria-label="有未读私教消息"
                          className="h-2 w-2 rounded-full bg-(--ct-accent-ink)"
                        />
                      ) : null}
                    </Button>
                    <span aria-hidden="true" className="h-4 w-px bg-(--ct-border)" />
                  </>
                ) : null}

                {isMemoryRoute ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <Network
                      className="h-4 w-4 shrink-0 text-(--ct-accent-ink)"
                      strokeWidth={1.5}
                    />
                    <span className="truncate text-xs font-medium text-(--ct-text)">
                      全局记忆图谱
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="back-to-lesson-btn"
                      onPress={() => void navigate({ to: '/' })}
                      className="h-7 shrink-0 gap-1 rounded-lg px-2 text-xs text-(--ct-text-2) hover:text-(--ct-text)"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>返回活教材</span>
                    </Button>
                  </div>
                ) : (
                  <div className="flex min-w-0 items-center gap-2">
                    <div
                      role="group"
                      aria-label="活教材视图模式切换"
                      data-testid="stage-mode-switcher"
                      className="flex items-center gap-0.5 rounded-lg border border-(--ct-border) bg-(--ct-bg) p-0.5"
                    >
                      {STAGE_MODE_OPTIONS.map((opt) => {
                        const Icon = opt.icon;
                        const selected = stageMode === opt.id;
                        const disabled = opt.id !== 'reading' && !hasAvailableLab;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={disabled}
                            aria-pressed={selected}
                            data-testid={`stage-mode-${opt.id}`}
                            onClick={() => setStageMode(opt.id)}
                            className={`flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-xs font-medium transition-colors ${
                              selected
                                ? 'border border-(--ct-border) bg-(--ct-surface) text-(--ct-text)'
                                : 'border border-transparent text-(--ct-text-2) hover:text-(--ct-text)'
                            } ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}
                          >
                            <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {stageMode === 'lab' && activeLabSectionId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        data-testid="back-to-section-btn"
                        onPress={() => requestScrollToSection(activeLabSectionId)}
                        className="h-7 shrink-0 gap-1 rounded-lg px-2 text-xs text-(--ct-accent-ink) hover:bg-(--ct-accent-soft)"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>
                          返回 §{activeLabSectionIndex >= 0 ? activeLabSectionIndex + 1 : 1} 章节
                        </span>
                      </Button>
                    ) : null}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {!isMemoryRoute && stageMode !== 'lab' ? (
                  <Button
                    isIconOnly
                    size="sm"
                    variant={lessonTocOpen ? 'secondary' : 'ghost'}
                    data-testid="lesson-toc-toggle-btn"
                    aria-label="切换章节目录"
                    onPress={() => setLessonTocOpen(!lessonTocOpen)}
                    className="h-7 w-7 shrink-0 rounded-lg text-(--ct-text-2) hover:text-(--ct-text)"
                  >
                    <ListTree className="h-4 w-4" strokeWidth={1.5} />
                  </Button>
                ) : null}

                {canCollapseStage ? (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    data-testid="collapse-stage-btn"
                    aria-label="收起学习舞台"
                    onPress={toggleStagePanel}
                    className="h-7 w-7 shrink-0 rounded-lg text-(--ct-text-2) hover:text-(--ct-text)"
                  >
                    <PanelRightClose className="h-4 w-4" strokeWidth={1.5} />
                  </Button>
                ) : null}
              </div>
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
