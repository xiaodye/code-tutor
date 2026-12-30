import { Button } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import {
  Brain,
  Code2,
  FlaskConical,
  Plus,
  Radio,
  Send,
  Sparkles,
  Square,
  Wrench,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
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
          className="mx-0.5 inline-flex items-center gap-1 rounded border border-[var(--ct-teal)]/40 bg-[var(--ct-teal-soft)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--ct-teal)] hover:underline"
        >
          <Code2 className="h-3 w-3" />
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
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--ct-border)] px-3.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ct-text)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--ct-accent)]" />
          <span>苏格拉底私教</span>
        </div>

        {workbenchMode === 'live' ? (
          <div className="flex items-center gap-1.5">
            <select
              aria-label="切换历史学习会话"
              data-testid="session-selector"
              value={activeSessionId ?? ''}
              onChange={(e) => {
                if (e.target.value) void selectSession(e.target.value);
              }}
              className="h-6 max-w-[140px] truncate rounded-md border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-1.5 text-[11px] text-[var(--ct-text)] focus:border-[var(--ct-accent)] focus:outline-none"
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
              variant="ghost"
              data-testid="new-session-btn"
              aria-label="新建学习会话"
              onPress={() => void createNewSession()}
              className="h-6 w-6 rounded-md border border-[var(--ct-border)] bg-[var(--ct-surface-2)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <span className="rounded-full border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2 py-0.5 text-[11px] text-[var(--ct-text-2)]">
            当前主题：{activeDemo}
          </span>
        )}
      </div>

      <div data-testid="chat-messages" className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {messages.map((msg) => (
          <article
            key={msg.id}
            data-testid={`chat-message-${msg.role}`}
            className={`rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed ${
              msg.role === 'user'
                ? 'ml-8 border-[var(--ct-accent)]/30 bg-[var(--ct-accent-soft)] text-[var(--ct-text)]'
                : msg.role === 'milestone'
                  ? 'mr-2 border-[var(--ct-amber)]/35 bg-[var(--ct-amber-soft)] text-[var(--ct-text)]'
                  : 'mr-4 border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-text)]'
            }`}
          >
            <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--ct-text-3)]">
              <span className="font-medium text-[var(--ct-text-2)]">
                {msg.role === 'user' ? '学习者' : (msg.tag ?? 'CodeTutor')}
              </span>
              <span>{msg.timestamp}</span>
            </div>

            {msg.thinking ? (
              <details
                data-testid="chat-thinking-block"
                className="mb-2 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface)] px-2.5 py-1.5 text-[11.5px] text-[var(--ct-text-2)]"
              >
                <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-[var(--ct-text-3)]">
                  <Brain className="h-3 w-3 text-[var(--ct-accent)]" />
                  <span>思考过程</span>
                </summary>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed">{msg.thinking}</p>
              </details>
            ) : null}

            {msg.toolCalls && msg.toolCalls.length > 0 ? (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {msg.toolCalls.map((tc) => (
                  <span
                    key={tc.toolCallId}
                    data-testid="chat-tool-badge"
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                      tc.isError
                        ? 'border-[var(--ct-red)]/35 bg-[var(--ct-red-soft)] text-[var(--ct-red)]'
                        : 'border-[var(--ct-teal)]/35 bg-[var(--ct-teal-soft)] text-[var(--ct-teal)]'
                    }`}
                  >
                    <Wrench className="h-2.5 w-2.5" />
                    <span>{tc.summary}</span>
                  </span>
                ))}
              </div>
            ) : null}

            <p className="whitespace-pre-wrap">
              {msg.text
                ? renderMessageTextWithCitations(msg.text)
                : msg.status === 'streaming'
                  ? '思考与生成中...'
                  : ''}
            </p>

            {msg.labId ? (
              <div className="mt-2">
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="reopen-message-lab-btn"
                  onPress={() => {
                    selectLab(msg.labId ?? null);
                    void navigate({ to: '/' });
                  }}
                  className="h-6 gap-1 rounded-md px-2 text-[11px]"
                >
                  <FlaskConical className="h-3 w-3 text-[var(--ct-accent)]" />
                  <span>在右侧舞台打开此课件</span>
                </Button>
              </div>
            ) : null}
          </article>
        ))}
      </div>

      <div
        data-testid="bridge-status-strip"
        className="flex items-center justify-between gap-2 border-t border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3.5 py-1.5 text-[11px] text-[var(--ct-text-2)]"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Radio className="h-3 w-3 shrink-0 text-[var(--ct-teal)]" />
          <span className="truncate" data-testid="bridge-sync-summary">
            syncState ×{bridge.syncCount} · {bridge.lastReason}
          </span>
        </div>
        <span
          data-testid="bridge-milestone-count"
          className="shrink-0 font-mono text-[10.5px] text-[var(--ct-text-3)]"
        >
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
              ? '向实时 Pi 私教提问，或要求生成交互实验课件...'
              : '输入编程概念或实验疑问...'
          }
          aria-label="输入问题"
          data-testid="chat-input"
          className="h-9 flex-1 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] focus:border-[var(--ct-accent)] focus:outline-none"
        />
        {isStreaming ? (
          <Button
            type="button"
            size="sm"
            variant="danger"
            data-testid="chat-stop-btn"
            onPress={() => void stopStreaming()}
            className="h-9 rounded-lg px-3 text-xs font-medium"
          >
            <Square className="h-3.5 w-3.5" />
            <span>停止</span>
          </Button>
        ) : (
          <Button
            type="submit"
            size="sm"
            variant="primary"
            data-testid="chat-send-btn"
            className="h-9 rounded-lg px-3 text-xs font-medium"
          >
            <Send className="h-3.5 w-3.5" />
            <span>发送</span>
          </Button>
        )}
      </form>
    </section>
  );
}
