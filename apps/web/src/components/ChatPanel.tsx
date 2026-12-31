import { Button } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import {
  BookOpen,
  Brain,
  FlaskConical,
  KeyRound,
  Lock,
  MessageSquare,
  PanelLeft,
  PanelLeftClose,
  PanelRightOpen,
  Plus,
  Radio,
  Send,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getDemoDefinition } from '../demos/registry';
import { useWorkbench } from '../state/workbench-context';
import { ResearchTraceCard } from './ResearchTraceCard';

interface ChatPanelProps {
  activeStageLabel: string;
  widthStyle?: string;
  isCompact: boolean;
}

export function ChatPanel({ activeStageLabel, widthStyle, isCompact }: ChatPanelProps) {
  const {
    hasModelConfig,
    activeSessionKind,
    sessions,
    activeSessionId,
    createNewSession,
    openSettings,
    setCompactDrawerOpen,
    layout,
    toggleChatPanel,
    toggleStagePanel,
    canCollapseChat,
    messages,
    sendMessage,
    distillMessageToLesson,
    isStreaming,
    stopStreaming,
    activeDemo,
    sessionLesson,
    pendingSelectionQuote,
    setPendingSelectionQuote,
    selectLab,
    setStageMode,
    requestScrollToSection,
    bridge,
  } = useWorkbench();
  const [draft, setDraft] = useState('');
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (pendingSelectionQuote) {
      chatInputRef.current?.focus();
    }
  }, [pendingSelectionQuote]);

  const currentDemo = getDemoDefinition(activeDemo);
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;
  const isReadOnlyDemo = activeSessionKind === 'demo';
  const isSoloExpanded = !layout.stageOpen;

  const headerTitle = isReadOnlyDemo
    ? currentDemo.shortLabel
    : (activeSession?.title ?? '新学习会话');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isStreaming || isReadOnlyDemo) return;
    setDraft('');
    void sendMessage(trimmed);
  };

  const contentWidthClass = isSoloExpanded ? 'mx-auto w-full max-w-3xl' : 'w-full';

  return (
    <section
      aria-label="苏格拉底私教对话区"
      data-testid="chat-panel"
      data-solo={isSoloExpanded ? 'true' : 'false'}
      style={widthStyle ? { width: widthStyle } : undefined}
      className={`flex min-h-0 min-w-0 flex-col bg-[var(--ct-surface)] ${
        widthStyle ? 'shrink-0' : 'flex-1'
      } ${isCompact && layout.stageOpen ? 'border-b border-[var(--ct-border)]' : ''}`}
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ct-border)] px-3">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-[var(--ct-text)]">
          {isCompact ? (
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

          <MessageSquare className="h-4 w-4 shrink-0 text-[var(--ct-text-2)]" strokeWidth={1.5} />
          <span data-testid="chat-panel-title" title={headerTitle} className="truncate">
            {headerTitle}
          </span>
          {isReadOnlyDemo ? (
            <span
              data-testid="chat-readonly-badge"
              className="shrink-0 rounded border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--ct-text-3)]"
            >
              只读示例
            </span>
          ) : null}
        </div>

        {canCollapseChat ? (
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            data-testid="collapse-chat-btn"
            aria-label="收起私教对话区"
            onPress={toggleChatPanel}
            className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
          >
            <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            data-testid="expand-stage-btn"
            aria-label="展开舞台"
            onPress={toggleStagePanel}
            className="h-7 shrink-0 gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
          >
            <span>展开舞台 · {activeStageLabel}</span>
            <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
        )}
      </div>

      <div data-testid="chat-messages" className="min-h-0 flex-1 overflow-y-auto p-4">
        <div data-testid="chat-messages-inner" className={`space-y-3 ${contentWidthClass}`}>
          {messages.map((msg) => (
            <article
              key={msg.id}
              data-testid={`chat-message-${msg.role}`}
              className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'ml-8 border-[var(--ct-accent)]/25 bg-[var(--ct-accent-soft)] text-[var(--ct-text)]'
                  : msg.role === 'milestone'
                    ? 'mr-2 border-[var(--ct-amber)]/30 bg-[var(--ct-amber-soft)] text-[var(--ct-text)]'
                    : 'mr-4 border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-text)]'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--ct-text-3)]">
                <span className="font-medium text-[var(--ct-text-2)]">
                  {msg.role === 'user' ? '学习者' : (msg.tag ?? 'CodeTutor')}
                </span>
                <span className="tabular-nums">{msg.timestamp}</span>
              </div>

              {msg.thinking ? (
                <details
                  data-testid="chat-thinking-block"
                  className="mb-2 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface)] px-3 py-2 text-xs text-[var(--ct-text-2)]"
                >
                  <summary className="flex cursor-pointer items-center gap-2 font-medium text-[var(--ct-text-3)]">
                    <Brain className="h-3.5 w-3.5 text-[var(--ct-text-3)]" strokeWidth={1.5} />
                    <span>思考过程</span>
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap leading-relaxed">{msg.thinking}</p>
                </details>
              ) : null}

              {msg.researchSteps && msg.researchSteps.length > 0 ? (
                <ResearchTraceCard steps={msg.researchSteps} />
              ) : null}

              {msg.toolCalls && msg.toolCalls.length > 0 ? (
                <div className="mb-2 flex flex-wrap gap-2">
                  {msg.toolCalls.map((tc) => (
                    <span
                      key={tc.toolCallId}
                      data-testid="chat-tool-badge"
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs ${
                        tc.isError
                          ? 'border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] text-[var(--ct-red)]'
                          : 'border-[var(--ct-border)] bg-[var(--ct-surface)] text-[var(--ct-text-2)]'
                      }`}
                    >
                      <Wrench className="h-3 w-3 text-[var(--ct-text-3)]" strokeWidth={1.5} />
                      <span>{tc.summary}</span>
                    </span>
                  ))}
                </div>
              ) : null}

              {msg.selectionQuote ? (
                <div
                  data-testid="message-selection-quote"
                  className="mb-2 rounded-md border-l-2 border-[var(--ct-accent)] bg-[var(--ct-surface)] px-2.5 py-1.5 text-xs text-[var(--ct-text-2)]"
                >
                  <div className="font-medium text-[var(--ct-accent-ink)]">
                    引用 · {msg.selectionQuote.sectionTitle}
                  </div>
                  <p className="mt-0.5 line-clamp-2">{msg.selectionQuote.excerpt}</p>
                </div>
              ) : null}

              <p className="whitespace-pre-wrap">
                {msg.text ? msg.text : msg.status === 'streaming' ? '思考与生成中' : ''}
              </p>

              {!isReadOnlyDemo &&
              sessionLesson &&
              msg.role === 'tutor' &&
              msg.text &&
              msg.status !== 'streaming' &&
              !(msg.changeCards && msg.changeCards.length > 0) &&
              !msg.id.startsWith('live-welcome-') ? (
                <div className="mt-2.5 flex justify-end">
                  <button
                    type="button"
                    data-testid="distill-to-lesson-btn"
                    disabled={isStreaming}
                    onClick={() => void distillMessageToLesson(msg.text)}
                    className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--ct-border)] bg-[var(--ct-surface)] px-2 text-[11px] font-medium text-[var(--ct-text-2)] transition-colors hover:border-[var(--ct-accent)]/40 hover:text-[var(--ct-accent-ink)] disabled:opacity-50"
                  >
                    <BookOpen className="h-3 w-3" strokeWidth={1.5} />
                    <span>沉淀到教材</span>
                  </button>
                </div>
              ) : null}

              {msg.changeCards && msg.changeCards.length > 0 ? (
                <div data-testid="lesson-change-cards" className="mt-3 space-y-1.5">
                  {msg.changeCards.map((card) => (
                    <button
                      key={card.cardId}
                      type="button"
                      data-testid={`lesson-change-card-${card.cardId}`}
                      onClick={() => {
                        if (card.targetType === 'lab' && card.labId) {
                          selectLab(card.labId);
                          setStageMode('lab');
                          void navigate({ to: '/' });
                        } else if (card.sectionId) {
                          requestScrollToSection(card.sectionId);
                          void navigate({ to: '/' });
                        } else {
                          setStageMode('reading');
                          void navigate({ to: '/' });
                        }
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--ct-accent)]/25 bg-[var(--ct-surface)] px-3 py-2 text-left text-xs transition-colors hover:border-[var(--ct-accent)] hover:bg-[var(--ct-accent-soft)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {card.targetType === 'lab' ? (
                          <FlaskConical
                            className="h-3.5 w-3.5 shrink-0 text-[var(--ct-accent-ink)]"
                            strokeWidth={1.5}
                          />
                        ) : (
                          <BookOpen
                            className="h-3.5 w-3.5 shrink-0 text-[var(--ct-accent-ink)]"
                            strokeWidth={1.5}
                          />
                        )}
                        <span className="truncate font-medium text-[var(--ct-text)]">
                          {card.summary}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--ct-accent-ink)]">
                        {card.version ? `v${card.version} →` : '定位 →'}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              {msg.labId && !(msg.changeCards ?? []).some((c) => c.targetType === 'lab') ? (
                <div className="mt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="reopen-message-lab-btn"
                    onPress={() => {
                      selectLab(msg.labId ?? null);
                      void navigate({ to: '/' });
                    }}
                    className="h-7 gap-2 rounded-lg px-2.5 text-xs font-medium"
                  >
                    <FlaskConical
                      className="h-3.5 w-3.5 text-[var(--ct-text-2)]"
                      strokeWidth={1.5}
                    />
                    <span>在右侧舞台打开此课件</span>
                  </Button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>

      <div
        data-testid="bridge-status-strip"
        className="border-t border-[var(--ct-border)] bg-[var(--ct-bg)] px-4 py-2 font-mono text-xs tabular-nums text-[var(--ct-text-3)]"
      >
        <div className={`flex items-center justify-between gap-3 ${contentWidthClass}`}>
          <div className="flex min-w-0 items-center gap-2">
            <Radio className="h-3.5 w-3.5 shrink-0 text-[var(--ct-text-3)]" strokeWidth={1.5} />
            <span className="truncate" data-testid="bridge-sync-summary">
              syncState ×{bridge.syncCount} · {bridge.lastReason}
            </span>
          </div>
          <span data-testid="bridge-milestone-count" className="shrink-0">
            {bridge.milestoneCount} milestones
          </span>
        </div>
      </div>

      {isReadOnlyDemo ? (
        <div
          data-testid="readonly-demo-bar"
          className="border-t border-[var(--ct-border)] bg-[var(--ct-surface)] p-3"
        >
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 py-2 ${contentWidthClass}`}
          >
            <div className="flex min-w-0 items-center gap-2 text-xs text-[var(--ct-text-2)]">
              <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--ct-text-3)]" strokeWidth={1.5} />
              <span className="truncate">
                只读内置示例 · 在右侧体验交互式课件，如需自由提问请新建会话
              </span>
            </div>
            <Button
              size="sm"
              variant="primary"
              data-testid="readonly-demo-cta-btn"
              onPress={() => {
                if (hasModelConfig) {
                  void createNewSession();
                } else {
                  openSettings('model');
                }
              }}
              className="h-8 shrink-0 gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              {hasModelConfig ? (
                <>
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>新建会话</span>
                </>
              ) : (
                <>
                  <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>配置模型</span>
                </>
              )}
            </Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="border-t border-[var(--ct-border)] bg-[var(--ct-surface)] p-3"
        >
          <div className={`space-y-2 ${contentWidthClass}`}>
            {pendingSelectionQuote ? (
              <div
                data-testid="selection-quote-chip"
                className="flex items-start justify-between gap-2 rounded-lg border border-[var(--ct-accent)]/35 bg-[var(--ct-accent-soft)] px-2.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[var(--ct-accent-ink)]">
                    {pendingSelectionQuote.intent === 'example' ? '补充举例' : '引用追问'} ·{' '}
                    {pendingSelectionQuote.sectionTitle}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[var(--ct-text-2)]">
                    “{pendingSelectionQuote.excerpt}”
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="remove-selection-quote-btn"
                  aria-label="移除引用"
                  onClick={() => setPendingSelectionQuote(null)}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--ct-text-3)] hover:bg-[var(--ct-surface)] hover:text-[var(--ct-text)]"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </div>
            ) : null}

            <div className="flex items-center gap-2">
              <input
                ref={chatInputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  pendingSelectionQuote
                    ? '输入关于该段内容的追问...'
                    : '向私教提问，或要求生成交互式课件'
                }
                aria-label="输入问题"
                data-testid="chat-input"
                className="h-9 flex-1 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 text-sm text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] transition-colors focus:border-[var(--ct-accent)] focus:outline-none"
              />
              {isStreaming ? (
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  data-testid="chat-stop-btn"
                  onPress={() => void stopStreaming()}
                  className="h-9 gap-2 rounded-lg px-4 text-xs font-medium"
                >
                  <Square className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>停止</span>
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  data-testid="chat-send-btn"
                  className="h-9 gap-2 rounded-lg px-4 text-xs font-medium"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>发送</span>
                </Button>
              )}
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
