import { Button } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  BookOpen,
  Brain,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  KeyRound,
  Lock,
  MessageSquare,
  PanelLeft,
  PanelLeftClose,
  PanelRightOpen,
  Plus,
  Send,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getDemoDefinition } from '../demos/registry';
import { useModelConfigView, useSessionListView } from '../query/use-server-state';
import { useLayoutStore } from '../state/layout-store';
import {
  useChatState,
  useSessionViewState,
  useStageState,
  useWorkbenchActions,
  useWorkbenchUiState,
} from '../state/workbench-provider';
import { ResearchTraceCard } from './ResearchTraceCard';

interface ChatPanelProps {
  activeStageLabel: string;
  widthStyle?: string;
  isCompact: boolean;
}

export function ChatPanel({ activeStageLabel, widthStyle, isCompact }: ChatPanelProps) {
  const { hasModelConfig } = useModelConfigView();
  const { sessions } = useSessionListView();
  const { stageOpen, toggleStagePanel } = useLayoutStore(
    useShallow((state) => ({
      stageOpen: state.stageOpen,
      toggleStagePanel: state.toggleStagePanel,
    })),
  );
  const { messages, isStreaming, toggleChatPanel } = useChatState(
    useShallow((state) => ({
      messages: state.messages,
      isStreaming: state.isStreaming,
      toggleChatPanel: state.toggleChatPanel,
    })),
  );
  const {
    activeSessionKind,
    activeSessionId,
    activeDemo,
    pendingSelectionQuote,
    setPendingSelectionQuote,
    setStageMode,
    requestScrollToSection,
  } = useSessionViewState(
    useShallow((state) => ({
      activeSessionKind: state.activeSessionKind,
      activeSessionId: state.activeSessionId,
      activeDemo: state.activeDemo,
      pendingSelectionQuote: state.pendingSelectionQuote,
      setPendingSelectionQuote: state.setPendingSelectionQuote,
      setStageMode: state.setStageMode,
      requestScrollToSection: state.requestScrollToSection,
    })),
  );
  const { sessionLesson, selectLab } = useStageState(
    useShallow((state) => ({
      sessionLesson: state.sessionLesson,
      selectLab: state.selectLab,
    })),
  );
  const { openSettings, setCompactDrawerOpen } = useWorkbenchUiState(
    useShallow((state) => ({
      openSettings: state.openSettings,
      setCompactDrawerOpen: state.setCompactDrawerOpen,
    })),
  );
  const { createNewSession, sendMessage, distillMessageToLesson, stopStreaming } =
    useWorkbenchActions();
  const [draft, setDraft] = useState('');
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    if (pendingSelectionQuote) {
      chatInputRef.current?.focus();
    }
  }, [pendingSelectionQuote]);

  const currentDemo = getDemoDefinition(activeDemo);
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;
  const isReadOnlyDemo = activeSessionKind === 'demo';
  const isSoloExpanded = !stageOpen;
  const latestTutorMessageId = messages.reduce<string | null>(
    (latest, message) => (message.role === 'tutor' ? message.id : latest),
    null,
  );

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

  // 活教材已在当前会话舞台挂载时不再导航，避免经过 `/` 的自动重定向造成路由闪烁与舞台重建
  const ensureActiveSessionRoute = () => {
    if (activeSessionKind !== 'live' || !activeSessionId) return;
    if (pathname === `/sessions/${activeSessionId}`) return;
    void navigate({ to: '/sessions/$sessionId', params: { sessionId: activeSessionId } });
  };

  const contentWidthClass = isSoloExpanded ? 'mx-auto w-full max-w-3xl' : 'w-full';
  const readonlyMessage = hasModelConfig
    ? '只读示例 · 新建会话后提问'
    : '只读示例 · 配置模型后提问';

  return (
    <section
      aria-label="苏格拉底私教对话区"
      data-testid="chat-panel"
      data-solo={isSoloExpanded ? 'true' : 'false'}
      style={widthStyle ? { width: widthStyle } : undefined}
      className={`flex min-h-0 min-w-0 flex-col bg-(--ct-surface) ${
        isCompact && stageOpen ? 'h-[60%] flex-none' : widthStyle ? 'shrink-0' : 'flex-1'
      } ${isCompact && stageOpen ? 'border-b border-(--ct-border)' : ''}`}
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-(--ct-border) px-3">
        <div className="flex min-w-0 items-center gap-2">
          {isCompact ? (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              data-testid="compact-open-sidebar-btn"
              aria-label="展开侧边栏"
              onPress={() => setCompactDrawerOpen(true)}
              className="h-8 w-8 shrink-0 rounded-lg text-(--ct-text-2) hover:text-(--ct-text) md:hidden"
            >
              <PanelLeft className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          ) : null}

          <MessageSquare className="h-4 w-4 shrink-0 text-(--ct-text-2)" strokeWidth={1.5} />
          <h2
            data-testid="chat-panel-title"
            title={headerTitle}
            className="truncate text-sm font-medium text-(--ct-text)"
          >
            {headerTitle}
          </h2>
        </div>

        {stageOpen ? (
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            data-testid="collapse-chat-btn"
            aria-label="收起私教对话区"
            onPress={toggleChatPanel}
            className="h-8 w-8 shrink-0 rounded-lg text-(--ct-text-2) hover:text-(--ct-text)"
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
            className="h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium text-(--ct-text-2) hover:text-(--ct-text)"
          >
            <span>展开舞台 · {activeStageLabel}</span>
            <PanelRightOpen className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        )}
      </div>

      <div data-testid="chat-messages" className="min-h-0 flex-1 overflow-y-auto">
        <div
          data-testid="chat-messages-inner"
          role="log"
          aria-label="对话记录"
          aria-live="polite"
          aria-relevant="additions text"
          className={`space-y-5 px-4 py-5 ${contentWidthClass}`}
        >
          {messages.map((msg) => (
            <article
              key={msg.id}
              data-testid={`chat-message-${msg.role}`}
              className={`relative ${
                msg.role === 'user'
                  ? 'ml-8 rounded-xl bg-(--ct-accent-soft) px-4 py-3'
                  : msg.role === 'milestone'
                    ? 'mr-2 rounded-r-lg border-l-2 border-(--ct-amber) bg-(--ct-amber-soft) py-2.5 pr-3 pl-3'
                    : 'pl-4'
              }`}
            >
              {msg.role === 'tutor' ? (
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-1 left-0 w-0.5 rounded-full ${
                    msg.id === latestTutorMessageId ? 'bg-(--ct-accent)' : 'bg-transparent'
                  }`}
                />
              ) : null}

              <div className="mb-2 flex items-center justify-between gap-3 text-xs text-(--ct-text-3)">
                <span
                  data-testid="chat-message-author"
                  className="min-w-0 truncate text-sm font-medium text-(--ct-text-2)"
                >
                  {msg.role === 'user' ? '学习者' : (msg.tag ?? 'WarmTutor')}
                </span>
                <span className="shrink-0 tabular-nums">{msg.timestamp}</span>
              </div>

              {msg.thinking ? (
                <details
                  data-testid="chat-thinking-block"
                  className="group mb-3 rounded-lg bg-(--ct-surface-2)/70 px-3 py-2 text-xs text-(--ct-text-2)"
                >
                  <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-(--ct-text-3) [&::-webkit-details-marker]:hidden">
                    <Brain className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span>思考过程</span>
                    <ChevronDown
                      className="ml-auto h-4 w-4 shrink-0 transition-transform duration-150 ease-(--ct-ease) group-open:rotate-180"
                      strokeWidth={1.5}
                    />
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap border-t border-(--ct-border) pt-2 leading-relaxed">
                    {msg.thinking}
                  </p>
                </details>
              ) : null}

              {msg.researchSteps && msg.researchSteps.length > 0 ? (
                <ResearchTraceCard steps={msg.researchSteps} />
              ) : null}

              {msg.toolCalls && msg.toolCalls.length > 0 ? (
                <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                  {msg.toolCalls.map((tc) => (
                    <span
                      key={tc.toolCallId}
                      data-testid="chat-tool-badge"
                      className={`inline-flex items-center gap-1.5 text-xs ${
                        tc.isError ? 'text-(--ct-red)' : 'text-(--ct-text-2)'
                      }`}
                    >
                      <Wrench
                        className={`h-4 w-4 shrink-0 ${tc.isError ? '' : 'text-(--ct-text-3)'}`}
                        strokeWidth={1.5}
                      />
                      <span>{tc.summary}</span>
                    </span>
                  ))}
                </div>
              ) : null}

              {msg.selectionQuote ? (
                <div
                  data-testid="message-selection-quote"
                  className="mb-3 rounded-r-lg border-l-2 border-(--ct-accent) bg-(--ct-surface) px-3 py-2 text-[13px] text-(--ct-text-2)"
                >
                  <div className="text-xs font-medium text-(--ct-accent-ink)">
                    引用 · {msg.selectionQuote.sectionTitle}
                  </div>
                  <p className="mt-1 line-clamp-2 leading-5">{msg.selectionQuote.excerpt}</p>
                </div>
              ) : null}

              <p
                className={`whitespace-pre-wrap text-sm leading-relaxed ${
                  msg.text ? '' : 'text-(--ct-text-3)'
                }`}
              >
                {msg.text ? msg.text : msg.status === 'streaming' ? '思考与生成中' : ''}
              </p>

              {!isReadOnlyDemo &&
              sessionLesson &&
              msg.role === 'tutor' &&
              msg.text &&
              msg.status !== 'streaming' &&
              !(msg.changeCards && msg.changeCards.length > 0) &&
              !msg.id.startsWith('live-welcome-') ? (
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    data-testid="distill-to-lesson-btn"
                    disabled={isStreaming}
                    onClick={() => void distillMessageToLesson(msg.text)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-(--ct-text-2) transition-colors hover:bg-(--ct-surface-2) hover:text-(--ct-accent-ink) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent) disabled:opacity-50"
                  >
                    <BookOpen className="h-4 w-4" strokeWidth={1.5} />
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
                          ensureActiveSessionRoute();
                        } else if (card.sectionId) {
                          requestScrollToSection(card.sectionId);
                          ensureActiveSessionRoute();
                        } else {
                          setStageMode('reading');
                          ensureActiveSessionRoute();
                        }
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg bg-(--ct-surface-2) px-3 py-2.5 text-left text-xs transition-colors hover:bg-(--ct-accent-soft) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {card.targetType === 'lab' ? (
                          <FlaskConical
                            className="h-4 w-4 shrink-0 text-(--ct-accent-ink)"
                            strokeWidth={1.5}
                          />
                        ) : (
                          <BookOpen
                            className="h-4 w-4 shrink-0 text-(--ct-accent-ink)"
                            strokeWidth={1.5}
                          />
                        )}
                        <span className="truncate font-medium text-(--ct-text)">
                          {card.summary}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-(--ct-accent-ink)">
                        定位
                        <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              {msg.labId && !(msg.changeCards ?? []).some((c) => c.targetType === 'lab') ? (
                <div className="mt-3">
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid="reopen-message-lab-btn"
                    onPress={() => {
                      selectLab(msg.labId ?? null);
                      ensureActiveSessionRoute();
                    }}
                    className="h-9 gap-2 rounded-lg px-2.5 text-[13px] font-medium text-(--ct-text-2) hover:text-(--ct-accent-ink)"
                  >
                    <FlaskConical className="h-4 w-4" strokeWidth={1.5} />
                    <span>在右侧舞台打开此课件</span>
                  </Button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>

      {isReadOnlyDemo ? (
        <div
          data-testid="readonly-demo-bar"
          className="border-t border-(--ct-border) bg-(--ct-surface) p-3"
        >
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${contentWidthClass}`}>
            <p className="flex min-w-0 flex-1 items-center gap-2 text-[13px] leading-5 text-(--ct-text-2)">
              <Lock className="h-4 w-4 shrink-0 text-(--ct-text-3)" strokeWidth={1.5} />
              <span data-testid="readonly-demo-message" className="min-w-0">
                {readonlyMessage}
              </span>
            </p>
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
              className="h-10 shrink-0 gap-2 rounded-lg px-4 text-sm font-medium"
            >
              {hasModelConfig ? (
                <>
                  <Plus className="h-4 w-4" strokeWidth={1.5} />
                  <span>新建会话</span>
                </>
              ) : (
                <>
                  <KeyRound className="h-4 w-4" strokeWidth={1.5} />
                  <span>配置模型</span>
                </>
              )}
            </Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="border-t border-(--ct-border) bg-(--ct-surface) p-3"
        >
          <div className={`space-y-2 ${contentWidthClass}`}>
            {pendingSelectionQuote ? (
              <div
                data-testid="selection-quote-chip"
                className="flex items-start justify-between gap-2 rounded-lg border border-(--ct-accent)/35 bg-(--ct-accent-soft) px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-(--ct-accent-ink)">
                    {pendingSelectionQuote.intent === 'example' ? '补充举例' : '引用追问'} ·{' '}
                    {pendingSelectionQuote.sectionTitle}
                  </div>
                  <p className="mt-1 line-clamp-2 text-(--ct-text-2)">
                    “{pendingSelectionQuote.excerpt}”
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="remove-selection-quote-btn"
                  aria-label="移除引用"
                  onClick={() => setPendingSelectionQuote(null)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-(--ct-text-3) transition-colors hover:bg-(--ct-surface) hover:text-(--ct-text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            ) : null}

            <div className="flex items-center gap-2">
              <input
                ref={chatInputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={pendingSelectionQuote ? '追问这段内容' : '输入问题'}
                aria-label="输入问题"
                enterKeyHint="send"
                data-testid="chat-input"
                className="h-10 flex-1 rounded-lg border border-(--ct-border) bg-(--ct-surface-2) px-3 text-sm text-(--ct-text) placeholder:text-(--ct-text-3) transition-colors focus:border-(--ct-accent) focus:outline-none"
              />
              {isStreaming ? (
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  data-testid="chat-stop-btn"
                  onPress={() => void stopStreaming()}
                  className="h-10 gap-2 rounded-lg px-4 text-sm font-medium"
                >
                  <Square className="h-4 w-4" strokeWidth={1.5} />
                  <span>停止</span>
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  data-testid="chat-send-btn"
                  className="h-10 gap-2 rounded-lg px-4 text-sm font-medium"
                >
                  <Send className="h-4 w-4" strokeWidth={1.5} />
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
