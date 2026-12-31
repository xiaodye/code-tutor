import type { LearningSession } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  ChevronDown,
  ChevronRight,
  Lock,
  LogIn,
  LogOut,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Settings,
  Trash2,
  UserRound,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/auth-context';
import { DEMO_LIST } from '../demos/registry';
import { formatRelativeSessionTime, groupSessionsByTime } from '../state/session-grouping';
import { useWorkbench } from '../state/workbench-context';
import { BrandMark } from './BrandMark';
import { DeleteSessionModal } from './DeleteSessionModal';

function SettingsTriggerButton({
  isHealthDegraded,
  onPress,
}: {
  isHealthDegraded: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      data-testid="open-settings-btn"
      aria-label="打开设置"
      onPress={onPress}
      className="relative h-8 w-8 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
    >
      <Settings className="h-4 w-4" strokeWidth={1.5} />
      {isHealthDegraded ? (
        <span
          data-testid="settings-health-dot"
          aria-label="后端服务异常"
          className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[var(--ct-red)]"
        />
      ) : null}
    </Button>
  );
}

export function SessionSidebar() {
  const {
    hasModelConfig,
    modelConfig,
    isHealthDegraded,
    openSettings,
    activeSessionKind,
    activeDemo,
    isDemoViewConfirmed,
    selectDemoSession,
    sessions,
    sessionsLoaded,
    activeSessionId,
    createNewSession,
    selectSession,
    renameSession,
    deleteSession,
    suppressNextAutoRedirect,
    layout,
    isCompact,
    compactDrawerOpen,
    setCompactDrawerOpen,
    setSidebarOpen,
    dueReviewCount,
    openStagePanel,
  } = useWorkbench();
  const { user, openAuthModal, logout } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const isMemoryActive = pathname.startsWith('/memory');
  const isDemoFallbackAtRoot =
    Boolean(user) && pathname === '/' && sessionsLoaded && sessions.length === 0;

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

  const closeCompactDrawer = () => {
    if (isCompact) {
      setCompactDrawerOpen(false);
    }
  };

  const handleCollapse = () => {
    if (isCompact) {
      setCompactDrawerOpen(false);
    } else {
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

  // 窄屏（< 768px）：默认完全隐藏（不渲染 52px 图标条），由主面板顶栏按钮唤起覆盖抽屉
  if (isCompact && !compactDrawerOpen) {
    return null;
  }

  // 桌面端收起态：原地折叠为 52px 固定极窄图标条
  if (!isCompact && !layout.sidebarOpen) {
    return (
      <aside
        aria-label="学习会话图标条"
        data-testid="sidebar-rail"
        className="hidden h-full w-[52px] shrink-0 flex-col items-center border-r border-[var(--ct-border)] bg-[var(--ct-surface)] md:flex"
      >
        <div className="flex h-10 w-full shrink-0 items-center justify-center border-b border-[var(--ct-border)]">
          <button
            type="button"
            data-testid="expand-sidebar-btn"
            aria-label="展开侧边栏"
            title="展开侧边栏"
            onClick={() => setSidebarOpen(true)}
            className="group flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ct-text-2)] transition-colors hover:bg-[var(--ct-surface-2)] hover:text-[var(--ct-text)]"
          >
            <BrandMark className="group-hover:hidden" />
            <PanelLeftOpen className="hidden h-4 w-4 group-hover:block" strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex flex-1 flex-col items-center gap-2 py-3">
          <Button
            isIconOnly
            size="sm"
            variant="outline"
            data-testid="new-session-btn"
            aria-label="新建会话"
            onPress={() => {
              void createNewSession().then((created) => {
                if (created) {
                  void navigate({ to: '/sessions/$sessionId', params: { sessionId: created.id } });
                }
              });
            }}
            className="h-8 w-8 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-text-2)] hover:border-[var(--ct-border-strong)] hover:text-[var(--ct-text)]"
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} />
          </Button>

          <Button
            isIconOnly
            size="sm"
            variant={isMemoryActive ? 'primary' : 'ghost'}
            data-testid="nav-memory-btn"
            aria-label="记忆图谱"
            onPress={() => {
              openStagePanel();
              void navigate({ to: '/memory' });
            }}
            className="relative h-8 w-8 rounded-lg"
          >
            <Network className="h-4 w-4" strokeWidth={1.5} />
            {dueReviewCount > 0 ? (
              <span
                data-testid="nav-memory-badge"
                aria-label={`${dueReviewCount} 个概念待复习`}
                className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--ct-red)] px-1 font-mono text-[10px] leading-none font-medium text-white tabular-nums"
              >
                {dueReviewCount}
              </span>
            ) : null}
          </Button>
        </div>

        <div className="flex w-full shrink-0 flex-col items-center gap-1 border-t border-[var(--ct-border)] py-2">
          {user ? (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              data-testid="sidebar-logout-btn"
              aria-label={`退出登录 (${user.email})`}
              onPress={() => void logout()}
              className="h-8 w-8 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          ) : (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              data-testid="sidebar-login-btn"
              aria-label="登录或注册"
              onPress={() => openAuthModal('login')}
              className="h-8 w-8 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
            >
              <LogIn className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          )}
          <SettingsTriggerButton
            isHealthDegraded={isHealthDegraded}
            onPress={() => openSettings(isHealthDegraded ? 'status' : 'model')}
          />
        </div>
      </aside>
    );
  }

  const modelSummary =
    hasModelConfig && modelConfig ? `${modelConfig.provider}/${modelConfig.model}` : '未配置模型';

  return (
    <>
      {isCompact ? (
        <div
          data-testid="session-sidebar-backdrop"
          onClick={() => setCompactDrawerOpen(false)}
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
        />
      ) : null}

      <aside
        aria-label="学习会话侧边栏"
        data-testid="session-sidebar"
        className={
          isCompact
            ? 'fixed inset-y-0 left-0 z-40 flex w-[260px] shrink-0 flex-col border-r border-[var(--ct-border)] bg-[var(--ct-surface)] shadow-xl'
            : 'hidden h-full w-[240px] shrink-0 flex-col border-r border-[var(--ct-border)] bg-[var(--ct-surface)] md:flex'
        }
      >
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ct-border)] px-3">
          <div className="flex min-w-0 items-center gap-2">
            <BrandMark />
            <span className="truncate text-sm font-medium text-[var(--ct-text)]">CodeTutor</span>
          </div>

          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            data-testid="collapse-sidebar-btn"
            aria-label="收起侧边栏"
            onPress={handleCollapse}
            className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
          >
            <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>

        <div className="shrink-0 space-y-1.5 px-3 pt-3 pb-1">
          <Button
            size="sm"
            variant="outline"
            data-testid="new-session-btn"
            onPress={() => {
              void createNewSession().then((created) => {
                if (created) {
                  void navigate({ to: '/sessions/$sessionId', params: { sessionId: created.id } });
                }
              });
              closeCompactDrawer();
            }}
            className="h-8 w-full justify-start gap-2 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2.5 text-xs font-medium text-[var(--ct-text)] hover:border-[var(--ct-border-strong)]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--ct-text-2)]" strokeWidth={1.5} />
            <span>新建会话</span>
          </Button>

          <button
            type="button"
            data-testid="nav-memory-btn"
            data-active={isMemoryActive ? 'true' : 'false'}
            onClick={() => {
              openStagePanel();
              void navigate({ to: '/memory' });
              closeCompactDrawer();
            }}
            className={`flex h-8 w-full items-center justify-between gap-2 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              isMemoryActive
                ? 'border-[var(--ct-accent)]/40 bg-[var(--ct-accent-soft)] text-[var(--ct-accent-ink)]'
                : 'border-transparent text-[var(--ct-text-2)] hover:bg-[var(--ct-surface-2)] hover:text-[var(--ct-text)]'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Network
                className={`h-3.5 w-3.5 shrink-0 ${
                  isMemoryActive ? 'text-[var(--ct-accent-ink)]' : 'text-[var(--ct-text-3)]'
                }`}
                strokeWidth={1.5}
              />
              <span className="truncate">记忆图谱</span>
            </span>
            {dueReviewCount > 0 ? (
              <span
                data-testid="nav-memory-badge"
                aria-label={`${dueReviewCount} 个概念待复习`}
                className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--ct-red)] px-1 font-mono text-[10px] leading-none font-medium text-white tabular-nums"
              >
                {dueReviewCount}
              </span>
            ) : null}
          </button>
        </div>

        <div
          data-testid="personal-sessions-list"
          className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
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
                                  void navigate({
                                    to: '/sessions/$sessionId',
                                    params: { sessionId: session.id },
                                  });
                                  closeCompactDrawer();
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
                const isActive =
                  activeSessionKind === 'demo' &&
                  activeDemo === item.id &&
                  (isDemoViewConfirmed || isDemoFallbackAtRoot);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      data-testid={`session-demo-${item.id}`}
                      data-active={isActive ? 'true' : 'false'}
                      onClick={() => {
                        selectDemoSession(item.id);
                        void navigate({ to: '/', search: { demo: item.id } });
                        closeCompactDrawer();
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

        <div className="shrink-0 border-t border-[var(--ct-border)] px-2 py-2">
          <div data-testid="sidebar-account-section" className="mb-1.5 flex items-center gap-1.5">
            {user ? (
              <>
                <div
                  title={user.email}
                  className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-xs text-[var(--ct-text-2)]"
                >
                  <UserRound
                    className="h-3.5 w-3.5 shrink-0 text-[var(--ct-accent-ink)]"
                    strokeWidth={1.5}
                  />
                  <span
                    data-testid="sidebar-user-email"
                    className="truncate font-mono text-[11px] text-[var(--ct-text)]"
                  >
                    {user.email}
                  </span>
                </div>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  data-testid="sidebar-logout-btn"
                  aria-label="退出登录"
                  onPress={() => void logout()}
                  className="h-8 w-8 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Button>
              </>
            ) : (
              <button
                type="button"
                data-testid="sidebar-login-btn"
                onClick={() => {
                  openAuthModal('login');
                  closeCompactDrawer();
                }}
                className="flex h-8 w-full items-center gap-2 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2.5 text-left text-xs font-medium text-[var(--ct-text)] transition-colors hover:border-[var(--ct-border-strong)]"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0 text-[var(--ct-text-2)]" strokeWidth={1.5} />
                <span className="truncate">登录 / 注册</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="sidebar-model-btn"
              onClick={() => {
                openSettings('model');
                closeCompactDrawer();
              }}
              title={modelSummary}
              className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-transparent px-2 text-left text-xs text-[var(--ct-text-2)] transition-colors hover:border-[var(--ct-border)] hover:bg-[var(--ct-surface-2)] hover:text-[var(--ct-text)]"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  hasModelConfig ? 'bg-[var(--ct-accent-ink)]' : 'bg-[var(--ct-text-3)]'
                }`}
              />
              <span
                data-testid="sidebar-model-summary"
                className={`truncate ${hasModelConfig ? 'font-mono text-[var(--ct-text)]' : ''}`}
              >
                {modelSummary}
              </span>
            </button>

            <SettingsTriggerButton
              isHealthDegraded={isHealthDegraded}
              onPress={() => {
                openSettings(isHealthDegraded ? 'status' : 'model');
                closeCompactDrawer();
              }}
            />
          </div>
        </div>
      </aside>

      <DeleteSessionModal
        session={pendingDelete}
        onCancel={() => setPendingDelete(null)}
        onConfirm={async (sessionId) => {
          const isCurrentRoute = pathname === `/sessions/${sessionId}`;
          const result = await deleteSession(sessionId);
          if (result.deletedActive || isCurrentRoute) {
            suppressNextAutoRedirect();
            void navigate({ to: '/', replace: true });
          }
        }}
      />
    </>
  );
}
