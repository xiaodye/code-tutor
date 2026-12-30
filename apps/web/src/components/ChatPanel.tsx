import { Button } from '@heroui/react';
import { Radio, Send, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useWorkbench } from '../state/workbench-context';

export function ChatPanel() {
  const { messages, appendMessage, activeDemo, bridge } = useWorkbench();
  const [draft, setDraft] = useState('');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    appendMessage({ role: 'user', text: trimmed });
    const snapshotHint = bridge.snapshot
      ? `（已附带最新画布快照：${JSON.stringify(bridge.snapshot)}）`
      : '';
    appendMessage({
      role: 'tutor',
      tag: '免 Key 模拟回复',
      text: `已收到你的问题「${trimmed}」${snapshotHint}。实时 Pi 私教与多模型流式引擎将在 Milestone 2 接入；当前可先在右侧舞台体验交互实验与图谱。`,
    });
    setDraft('');
  };

  return (
    <section
      aria-label="苏格拉底私教对话区"
      data-testid="chat-panel"
      className="flex min-h-0 flex-col border-r border-[var(--ct-border)] bg-[var(--ct-surface)]"
    >
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--ct-border)] px-3.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ct-text)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--ct-accent)]" />
          <span>苏格拉底私教</span>
        </div>
        <span className="rounded-full border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2 py-0.5 text-[11px] text-[var(--ct-text-2)]">
          当前主题：{activeDemo}
        </span>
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
            <p className="whitespace-pre-wrap">{msg.text}</p>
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
          placeholder="输入编程概念或实验疑问..."
          aria-label="输入问题"
          className="h-9 flex-1 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] focus:border-[var(--ct-accent)] focus:outline-none"
        />
        <Button
          type="submit"
          size="sm"
          variant="primary"
          className="h-9 rounded-lg px-3 text-xs font-medium"
        >
          <Send className="h-3.5 w-3.5" />
          <span>发送</span>
        </Button>
      </form>
    </section>
  );
}
