import type { LessonChangeKind, LessonStageMode } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  ArrowLeft,
  BookOpen,
  Columns2,
  FlaskConical,
  History,
  ListTree,
  Network,
  PanelLeft,
  PanelLeftOpen,
  PanelRightClose,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getDemoLesson } from '../demos/demo-lessons';
import { useSplitResizer } from '../state/use-split-resizer';
import { useWorkbench } from '../state/workbench-context';
import { ChatPanel } from './ChatPanel';
import { SessionSidebar } from './SessionSidebar';
import { SettingsModal } from './SettingsModal';

interface StageModeOption {
  id: LessonStageMode;
  label: string;
  icon: typeof BookOpen;
}

const STAGE_MODE_OPTIONS: StageModeOption[] = [
  { id: 'reading', label: '纯阅读', icon: BookOpen },
  { id: 'split', label: '分屏对照', icon: Columns2 },
  { id: 'lab', label: '沉浸实验', icon: FlaskConical },
];

const REVISION_KIND_LABEL: Record<LessonChangeKind, string> = {
  created: '初版',
  updated: '修订',
  appended: '补充',
  inserted: '新增章节',
  removed: '移除',
  undone: '已恢复',
};

export function WorkbenchLayout({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isMemoryRoute = pathname.startsWith('/memory');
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
    activeSessionKind,
    activeDemo,
    activeLab,
    sessionLesson,
    lessonRevisions,
    undoLessonRevision,
    stageMode,
    setStageMode,
    lessonTocOpen,
    setLessonTocOpen,
    requestScrollToSection,
  } = useWorkbench();
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false);
  const historyMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!historyMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (historyMenuRef.current && !historyMenuRef.current.contains(event.target as Node)) {
        setHistoryMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [historyMenuOpen]);

  // 收到后端 SSE lab_generated 事件时，自动将右侧舞台切换回单会话舞台
  useEffect(() => {
    if (!lastAutoSwitchedLabId) return;
    clearAutoSwitchSignal();
    if (pathname !== '/') {
      void navigate({ to: '/' });
    }
  }, [clearAutoSwitchSignal, lastAutoSwitchedLabId, navigate, pathname]);

  // 窄屏（< 768px）下分屏自动折叠为单视图（纯阅读）
  const effectiveStageMode: LessonStageMode =
    isCompact && stageMode === 'split' ? 'reading' : stageMode;
  const hasAvailableLab = activeSessionKind === 'demo' || Boolean(activeLab);
  const demoLesson = getDemoLesson(activeDemo);
  const activeLesson = activeSessionKind === 'demo' ? demoLesson.document : sessionLesson;
  const activeLabSectionId =
    activeSessionKind === 'demo' ? demoLesson.labSectionId : (activeLab?.sectionId ?? null);
  const activeLabSectionIndex =
    activeLabSectionId && activeLesson
      ? activeLesson.sections.findIndex((s) => s.sectionId === activeLabSectionId)
      : -1;
  const latestLessonRevision = lessonRevisions[0] ?? null;
  const canUndoLesson =
    !isMemoryRoute &&
    activeSessionKind === 'live' &&
    Boolean(sessionLesson) &&
    (sessionLesson?.version ?? 0) > 1 &&
    latestLessonRevision?.changeKind !== 'undone' &&
    effectiveStageMode !== 'lab';
  const showLessonHistory =
    !isMemoryRoute &&
    activeSessionKind === 'live' &&
    Boolean(sessionLesson) &&
    (lessonRevisions.length > 1 || (sessionLesson?.version ?? 0) > 1) &&
    effectiveStageMode !== 'lab';

  const isDesktopDualSplit = !isCompact && layout.chatOpen && layout.stageOpen;
  const { containerRef, clampedChatRatio, isDragging, resizerHandlers } = useSplitResizer({
    enabled: isDesktopDualSplit,
    ratio: layout.chatWidthRatio,
    onCommitRatio: setChatWidthRatio,
    onResetRatio: resetChatWidthRatio,
  });

  const activeStageLabel = isMemoryRoute ? '记忆图谱' : '活教材';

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
                  ? 'w-0.5 bg-[var(--ct-accent)]'
                  : 'w-px bg-[var(--ct-border)] group-hover:w-0.5 group-hover:bg-[var(--ct-accent)]'
              }`}
            />
          </div>
        ) : null}

        {layout.stageOpen ? (
          <section
            aria-label={isMemoryRoute ? '全局记忆图谱视图' : '活教材学习舞台'}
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

                {isMemoryRoute ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <Network
                      className="h-4 w-4 shrink-0 text-[var(--ct-accent-ink)]"
                      strokeWidth={1.5}
                    />
                    <span className="truncate text-xs font-medium text-[var(--ct-text)]">
                      全局记忆图谱
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="back-to-lesson-btn"
                      onPress={() => void navigate({ to: '/' })}
                      className="h-7 shrink-0 gap-1 rounded-lg px-2 text-xs text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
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
                      className="flex items-center gap-0.5 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-bg)] p-0.5"
                    >
                      {STAGE_MODE_OPTIONS.filter((opt) => !(isCompact && opt.id === 'split')).map(
                        (opt) => {
                          const Icon = opt.icon;
                          const selected = effectiveStageMode === opt.id;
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
                                  ? 'border border-[var(--ct-border)] bg-[var(--ct-surface)] text-[var(--ct-text)]'
                                  : 'border border-transparent text-[var(--ct-text-2)] hover:text-[var(--ct-text)]'
                              } ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}
                            >
                              <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                              <span>{opt.label}</span>
                            </button>
                          );
                        },
                      )}
                    </div>

                    {effectiveStageMode === 'lab' && activeLabSectionId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        data-testid="back-to-section-btn"
                        onPress={() => requestScrollToSection(activeLabSectionId)}
                        className="h-7 shrink-0 gap-1 rounded-lg px-2 text-xs text-[var(--ct-accent-ink)] hover:bg-[var(--ct-accent-soft)]"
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
                {canUndoLesson ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid="lesson-undo-btn"
                    onPress={() => void undoLessonRevision()}
                    className="h-7 shrink-0 gap-1 rounded-lg px-2 text-xs text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
                  >
                    <Undo2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>撤销本次修改</span>
                  </Button>
                ) : null}

                {showLessonHistory && sessionLesson ? (
                  <div ref={historyMenuRef} className="relative">
                    <Button
                      size="sm"
                      variant={historyMenuOpen ? 'secondary' : 'ghost'}
                      data-testid="lesson-history-btn"
                      aria-label="活教材修订历史快照"
                      aria-expanded={historyMenuOpen}
                      onPress={() => setHistoryMenuOpen((prev) => !prev)}
                      className="h-7 shrink-0 gap-1 rounded-lg px-2 font-mono text-xs text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
                    >
                      <History className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>v{sessionLesson.version}</span>
                    </Button>

                    {historyMenuOpen ? (
                      <div
                        data-testid="lesson-history-popover"
                        role="dialog"
                        aria-label="活教材修订历史快照列表"
                        className="absolute top-9 right-0 z-40 w-80 rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)] p-2 shadow-lg"
                      >
                        <div className="flex items-center justify-between border-b border-[var(--ct-border)] px-2 pb-1.5">
                          <span className="text-xs font-medium text-[var(--ct-text)]">
                            活教材修订历史
                          </span>
                          <span className="font-mono text-[11px] text-[var(--ct-text-3)]">
                            共 {lessonRevisions.length} 个快照
                          </span>
                        </div>
                        <div className="mt-1.5 max-h-64 space-y-1 overflow-y-auto">
                          {lessonRevisions.map((rev) => {
                            const isCurrent = rev.version === sessionLesson.version;
                            return (
                              <div
                                key={rev.id}
                                data-testid={`lesson-revision-item-${rev.version}`}
                                className={`flex items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-xs ${
                                  isCurrent
                                    ? 'bg-[var(--ct-accent-soft)]'
                                    : 'hover:bg-[var(--ct-surface-2)]'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-medium text-[var(--ct-text)]">
                                      v{rev.version}
                                    </span>
                                    <span className="rounded bg-[var(--ct-surface-2)] px-1.5 py-0.5 text-[10px] text-[var(--ct-text-2)]">
                                      {REVISION_KIND_LABEL[rev.changeKind]}
                                    </span>
                                    {isCurrent ? (
                                      <span className="text-[10px] font-medium text-[var(--ct-accent-ink)]">
                                        当前
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--ct-text-2)]">
                                    {rev.summary}
                                  </p>
                                </div>
                                {!isCurrent ? (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    data-testid={`lesson-restore-version-${rev.version}`}
                                    onPress={() => {
                                      setHistoryMenuOpen(false);
                                      void undoLessonRevision(rev.version);
                                    }}
                                    className="h-6 shrink-0 rounded-md px-2 text-[11px] text-[var(--ct-accent-ink)] hover:bg-[var(--ct-accent-soft)]"
                                  >
                                    恢复
                                  </Button>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {!isMemoryRoute && effectiveStageMode !== 'lab' ? (
                  <Button
                    isIconOnly
                    size="sm"
                    variant={lessonTocOpen ? 'secondary' : 'ghost'}
                    data-testid="lesson-toc-toggle-btn"
                    aria-label="切换章节目录"
                    onPress={() => setLessonTocOpen(!lessonTocOpen)}
                    className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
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
                    className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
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
