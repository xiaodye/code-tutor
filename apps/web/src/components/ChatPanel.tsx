import { Button } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import {
  Brain,
  Code2,
  FlaskConical,
  MessageSquare,
  Plus,
  Radio,
  Send,
  Square,
  Wrench,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { getDemoDefinition } from '../demos/registry';
import { useWorkbench } from '../state/workbench-context';

const CITATION_REGEX = /\[([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?\]/g;

export function ChatPanel() {
  const {
    workbenchMode,
    sessions,
    activeSessionId,
    createNewSession,
    selectSession,
    messages,
    sendMessage,
    isStreaming,
    stopStreaming,
    activeDemo,
    selectLab,
    openSourceCitation,
    bridge,
  } = useWorkbench();
  const [draft, setDraft] = useState('');
  const navigate = useNavigate();

  const currentDemoCategory = getDemoDefinition(activeDemo).category;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) return;
    setDraft('');
    void sendMessage(trimmed);
  };

  const renderMessageTextWithCitations = (text: string): ReactNode => {
    const parts: ReactNode[] = [];
    let lastIndex = 0;

    for (const match of text.matchAll(CITATION_REGEX)) {
      const idx = match.index ?? 0;
      const full = match[0];
      const filePath = match[1] ?? '';
      const startLine = Number.parseInt(match[2] ?? '1', 10);
      const endLine = match[3] ? Number.parseInt(match[3], 10) : startLine;

      if (idx > lastIndex) {
        parts.push(text.slice(lastIndex, idx));
      }

      parts.push(
        <button
          key={`${filePath}-${startLine}-${idx}`}
          type="button"
          data-testid="source-citation-link"
          onClick={() => {
            openSourceCitation({ path: filePath, startLine, endLine });
            void navigate({ to: '/source' });
          }}
          className="mx-0.5 inline-flex items-center gap-1 rounded border border-[var(--ct-border-strong)] bg-[var(--ct-surface)] px-1.5 py-0.5 font-mono text-xs font-normal tabular-nums text-[var(--ct-accent-ink)] transition-colors hover:border-[var(--ct-accent)] hover:bg-[var(--ct-surface-3)]"
        >
          <Code2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>{full.slice(1, -1)}</span>
        </button>,
      );

      lastIndex = idx + full.length;
    }

    if (lastIndex < text.length) {
      parts.push(text.slice(lastIndex));
    }

    return parts.length > 0 ? parts : text;
  };

  return (
    <section
      aria-label="苏格拉底私教对话区"
      data-testid="chat-panel"
      className="flex min-h-0 flex-col border-r border-[var(--ct-border)] bg-[var(--ct-surface)]"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ct-border)] px-4">
        <div className="flex items-center gap-2 text-xs font-medium text-[var(--ct-text)]">
          <MessageSquare className="h-4 w-4 text-[var(--ct-text-2)]" strokeWidth={1.5} />
          <span>苏格拉底私教</span>
        </div>

        {workbenchMode === 'live' ? (
          <div className="flex items-center gap-2">
            <select
              aria-label="切换历史学习会话"
              data-testid="session-selector"
              value={activeSessionId ?? ''}
              onChange={(e) => {
                if (e.target.value) void selectSession(e.target.value);
              }}
              className="h-7 max-w-[160px] truncate rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2 text-xs text-[var(--ct-text)] focus:border-[var(--ct-accent)] focus:outline-none"
            >
              {sessions.length === 0 ? (
                <option value="">新学习会话</option>
              ) : (
                sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))
              )}
            </select>
            <Button
              isIconOnly
              size="sm"
              variant="outline"
              data-testid="new-session-btn"
              aria-label="新建学习会话"
              onPress={() => void createNewSession()}
              className="h-7 w-7 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
          </div>
        ) : (
          <span className="truncate text-xs text-[var(--ct-text-3)]">{currentDemoCategory}</span>
        )}
      </div>

      <div data-testid="chat-messages" className="flex-1 space-y-3 overflow-y-auto p-4">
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

            <p className="whitespace-pre-wrap">
              {msg.text
                ? renderMessageTextWithCitations(msg.text)
                : msg.status === 'streaming'
                  ? '思考与生成中'
                  : ''}
            </p>

            {msg.labId ? (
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

      <div
        data-testid="bridge-status-strip"
        className="flex items-center justify-between gap-3 border-t border-[var(--ct-border)] bg-[var(--ct-bg)] px-4 py-2 font-mono text-xs tabular-nums text-[var(--ct-text-3)]"
      >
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

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-[var(--ct-border)] bg-[var(--ct-surface)] p-3"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            workbenchMode === 'live'
              ? '向私教提问，或要求生成交互实验'
              : '输入编程概念或实验疑问'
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
      </form>
    </section>
  );
}
