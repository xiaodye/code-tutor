import type { LearningSession } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { AlertTriangle, X } from 'lucide-react';
import { useEffect, useState } from 'react';

interface DeleteSessionModalProps {
  session: LearningSession | null;
  onCancel: () => void;
  onConfirm: (sessionId: string) => Promise<void>;
}

export function DeleteSessionModal({ session, onCancel, onConfirm }: DeleteSessionModalProps) {
  if (!session) return null;
  return (
    <DeleteSessionDialog
      key={session.id}
      session={session}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

function DeleteSessionDialog({
  session,
  onCancel,
  onConfirm,
}: {
  session: LearningSession;
  onCancel: () => void;
  onConfirm: (sessionId: string) => Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onCancel, submitting]);

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onConfirm(session.id);
      onCancel();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '删除学习会话失败，请稍后重试');
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-session-dialog-title"
      data-testid="delete-session-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onCancel();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--ct-border-strong)] bg-[var(--ct-surface)] p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--ct-red)]" strokeWidth={1.5} />
            <h2
              id="delete-session-dialog-title"
              className="text-sm font-medium text-[var(--ct-text)]"
            >
              删除学习会话
            </h2>
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="关闭删除确认弹窗"
            isDisabled={submitting}
            onPress={onCancel}
            className="h-8 w-8 rounded-lg text-[var(--ct-text-2)]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>

        <div className="mt-3 space-y-2 text-xs leading-relaxed text-[var(--ct-text-2)]">
          <p>
            即将删除会话{' '}
            <span className="font-medium text-[var(--ct-text)]">「{session.title}」</span>。
          </p>
          <p>删除后将同时移除该会话下的全部对话记录与已生成的交互课件，且无法撤销。</p>
        </div>

        {errorMsg ? (
          <p
            data-testid="delete-session-error"
            className="mt-4 rounded-lg border border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] px-3 py-2 text-xs text-[var(--ct-red)]"
          >
            {errorMsg}
          </p>
        ) : null}

        <div className="mt-6 flex items-center justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            data-testid="cancel-delete-session-btn"
            isDisabled={submitting}
            onPress={onCancel}
            className="h-9 rounded-lg px-4 text-xs font-medium"
          >
            取消
          </Button>
          <Button
            size="sm"
            variant="danger"
            data-testid="confirm-delete-session-btn"
            isDisabled={submitting}
            onPress={() => void handleConfirm()}
            className="h-9 rounded-lg px-4 text-xs font-medium"
          >
            {submitting ? '正在删除...' : '确认删除'}
          </Button>
        </div>
      </div>
    </div>
  );
}
