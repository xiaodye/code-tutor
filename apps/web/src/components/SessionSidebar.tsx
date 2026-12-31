import type { LearningSession } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  ChevronDown,
  ChevronRight,
  Lock,
  PanelLeftClose,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_LIST } from '../demos/registry';
import { isCompactViewport } from '../state/layout-storage';
import { formatRelativeSessionTime, groupSessionsByTime } from '../state/session-grouping';
import { useWorkbench } from '../state/workbench-context';
import { DeleteSessionModal } from './DeleteSessionModal';

export function SessionSidebar() {
  const {
    hasModelConfig,
    activeSessionKind,
    activeDemo,
    selectDemoSession,
    sessions,
    activeSessionId,
    createNewSession,
    selectSession,
    renameSession,
    deleteSession,
    setSidebarOpen,
  } = useWorkbench();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();

  const [demosExpanded, setDemosExpanded] = useState(true);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [pendingDelete, setPendingDelete] = useState<LearningSession | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const renameSettledRef = useRef<boolean>(false);

  const groupedSections = useMemo(() => groupSessionsByTime(sessions), [sessions]);

  useEffect(() => {
    if (editingSessionId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingSessionId]);

  const closeDrawerOnCompactViewport = () => {
    if (isCompactViewport()) {
      setSidebarOpen(false);
    }
  };

  const startRename = (session: LearningSession) => {
    renameSettledRef.current = false;
    setEditingSessionId(session.id);
    setEditingTitle(session.title);
  };

  const cancelRename = () => {
    renameSettledRef.current = true;
    setEditingSessionId(null);
    setEditingTitle('');
  };

  const commitRename = async (session: LearningSession) => {
    if (renameSettledRef.current) return;
    renameSettledRef.current = true;
    const trimmed = editingTitle.trim();
    setEditingSessionId(null);
    setEditingTitle('');
    if (!trimmed || trimmed === session.title) return;
    try {
      await renameSession(session.id, trimmed);
    } catch {
      // 保持原列表标题不崩溃
    }
  };

  return (
    <>
      <div
        data-testid="session-sidebar-backdrop"
        onClick={() => setSidebarOpen(false)}
        className="fixed inset-x-0 top-12 bottom-0 z-30 bg-black/50 md:hidden"
      />

      <aside
        aria-label="学习会话侧边栏"
        data-testid="session-sidebar"
        className="fixed inset-y-12 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-[var(--ct-border)] bg-[var(--ct-surface)] md:static md:inset-auto md:z-auto md:w-56"
      >
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ct-border)] px-3">
          <Button
            size="sm"
            variant="outline"
            data-testid="new-session-btn"
            onPress={() => {
              void createNewSession();
              closeDrawerOnCompactViewport();
            }}
            className="h-7 flex-1 justify-start gap-2 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2 text-xs font-medium text-[var(--ct-text)] hover:border-[var(--ct-border-strong)]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--ct-text-2)]" strokeWidth={1.5} />
            <span>新建会话</span>
          </Button>

          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            data-testid="collapse-sidebar-btn"
            aria-label="收起会话侧边栏"
            onPress={() => setSidebarOpen(false)}
            className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
          >
            <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>

        <div
          data-testid="personal-sessions-list"
          className="min-h-0 flex-1 overflow-y-auto px-2 py-3"
        >
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="text-xs font-medium text-[var(--ct-text-3)]">我的会话</span>
            {sessions.length > 0 ? (
              <span className="font-mono text-xs tabular-nums text-[var(--ct-text-3)]">
                {sessions.length}
              </span>
            ) : null}
          </div>

          {groupedSections.length === 0 ? (
            <div
              data-testid="sessions-empty-hint"
              className="rounded-lg border border-dashed border-[var(--ct-border)] px-3 py-3 text-xs leading-relaxed text-[var(--ct-text-3)]"
            >
              {hasModelConfig
                ? '暂无历史会话，点击上方「新建会话」或直接提问开始'
                : '配置模型后可创建个人私教会话，或先体验下方内置示例'}
            </div>
          ) : (
            <div className="space-y-4">
              {groupedSections.map((section) => (
                <div key={section.key} data-testid={`session-group-${section.key}`}>
                  <div className="mb-1 px-2 text-xs text-[var(--ct-text-3)]">{section.label}</div>
                  <ul className="space-y-0.5">
                    {section.sessions.map((session) => {
                      const isActive =
                        activeSessionKind === 'live' && activeSessionId === session.id;
                      const isEditing = editingSessionId === session.id;
                      const relativeTime = formatRelativeSessionTime(session.updatedAt);

                      return (
                        <li
                          key={session.id}
                          data-testid={`session-item-${session.id}`}
                          data-active={isActive ? 'true' : 'false'}
                          className={`group relative flex items-center gap-1 rounded-lg border transition-colors ${
                            isActive
                              ? 'border-[var(--ct-border-strong)] bg-[var(--ct-surface-2)] text-[var(--ct-text)]'
                              : 'border-transparent text-[var(--ct-text-2)] hover:bg-[var(--ct-surface-2)]/70 hover:text-[var(--ct-text)]'
                          }`}
                        >
                          {isEditing ? (
                            <div className="flex w-full items-center px-2 py-1.5">
                              <input
                                ref={renameInputRef}
                                type="text"
                                value={editingTitle}
                                data-testid="rename-session-input"
                                aria-label="输入新的会话标题"
                                maxLength={120}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing) return;
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void commitRename(session);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelRename();
                                  }
                                }}
                                onBlur={() => void commitRename(session)}
                                className="h-7 w-full rounded-md border border-[var(--ct-accent)] bg-[var(--ct-bg)] px-2 text-xs text-[var(--ct-text)] focus:outline-none"
                              />
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  void selectSession(session.id);
                                  closeDrawerOnCompactViewport();
                                }}
                                className="flex min-w-0 flex-1 flex-col items-start gap-0.5 px-2 py-2 text-left"
                              >
                                <span
                                  title={session.title}
                                  className="w-full truncate text-xs font-medium"
                                >
                                  {session.title}
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-[var(--ct-text-3)]">
                                  {relativeTime}
                                </span>
                              </button>

                              <div
                                className={`flex shrink-0 items-center gap-0.5 pr-1.5 transition-opacity ${
                                  isActive
                                    ? 'opacity-100'
                                    : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
                                }`}
                              >
                                <button
                                  type="button"
                                  data-testid={`rename-session-btn-${session.id}`}
                                  aria-label={`重命名会话 ${session.title}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    startRename(session);
                                  }}
                                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--ct-text-3)] transition-colors hover:bg-[var(--ct-surface-3)] hover:text-[var(--ct-text)]"
                                >
                                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
                                </button>
                                <button
                                  type="button"
                                  data-testid={`delete-session-btn-${session.id}`}
                                  aria-label={`删除会话 ${session.title}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPendingDelete(session);
                                  }}
                                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--ct-text-3)] transition-colors hover:bg-[var(--ct-red-soft)] hover:text-[var(--ct-red)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                                </button>
                              </div>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          data-testid="demo-sessions-section"
          className="shrink-0 border-t border-[var(--ct-border)] bg-[var(--ct-bg)]/50 px-2 py-2"
        >
          <button
            type="button"
            data-testid="demo-sessions-toggle"
            aria-expanded={demosExpanded}
            onClick={() => setDemosExpanded((prev) => !prev)}
            className="flex w-full items-center justify-between rounded-md px-2 py-1 text-xs font-medium text-[var(--ct-text-2)] transition-colors hover:bg-[var(--ct-surface-2)] hover:text-[var(--ct-text)]"
          >
            <span className="flex items-center gap-1.5">
              {demosExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 text-[var(--ct-text-3)]" strokeWidth={1.5} />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[var(--ct-text-3)]" strokeWidth={1.5} />
              )}
              <span>内置示例</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="rounded border border-[var(--ct-border)] bg-[var(--ct-surface)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--ct-text-3)]">
                只读
              </span>
              <span className="font-mono text-xs tabular-nums text-[var(--ct-text-3)]">
                {DEMO_LIST.length}
              </span>
            </span>
          </button>

          {demosExpanded ? (
            <ul className="mt-2 space-y-0.5">
              {DEMO_LIST.map((item) => {
                const isActive = activeSessionKind === 'demo' && activeDemo === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      data-testid={`session-demo-${item.id}`}
                      data-active={isActive ? 'true' : 'false'}
                      onClick={() => {
                        selectDemoSession(item.id);
                        if (pathname !== '/') {
                          void navigate({ to: '/' });
                        }
                        closeDrawerOnCompactViewport();
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-2 text-left text-xs transition-colors ${
                        isActive
                          ? 'border-[var(--ct-border-strong)] bg-[var(--ct-surface-2)] font-medium text-[var(--ct-text)]'
                          : 'border-transparent text-[var(--ct-text-2)] hover:bg-[var(--ct-surface-2)]/70 hover:text-[var(--ct-text)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Lock
                          className="h-3.5 w-3.5 shrink-0 text-[var(--ct-text-3)]"
                          strokeWidth={1.5}
                        />
                        <span className="truncate" title={item.title}>
                          {item.title}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-[var(--ct-text-3)]">只读</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </aside>

      <DeleteSessionModal
        session={pendingDelete}
        onCancel={() => setPendingDelete(null)}
        onConfirm={deleteSession}
      />
    </>
  );
}
