import type { LessonAnchoredLab } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { FlaskConical, Loader2, Maximize2, RefreshCw, TriangleAlert } from 'lucide-react';

interface LabAnchorCardProps {
  lab: LessonAnchoredLab;
  isActive: boolean;
  isRegenerating?: boolean;
  onOpenLab: (labId: string) => void;
  onRegenerateLab?: (labId: string) => void;
}

const STATUS_META: Record<
  LessonAnchoredLab['status'],
  { label: string; badgeClass: string; dotClass: string }
> = {
  ready: {
    label: '可交互',
    badgeClass: 'border-[var(--ct-green)]/30 bg-[var(--ct-green-soft)] text-[var(--ct-green)]',
    dotClass: 'bg-[var(--ct-green)]',
  },
  generating: {
    label: '交互式课件构建中…',
    badgeClass:
      'border-[var(--ct-accent)]/30 bg-[var(--ct-accent-soft)] text-[var(--ct-accent-ink)]',
    dotClass: 'bg-[var(--ct-accent-ink)]',
  },
  healing: {
    label: '自动修复中…',
    badgeClass: 'border-[var(--ct-amber)]/30 bg-[var(--ct-amber-soft)] text-[var(--ct-amber)]',
    dotClass: 'bg-[var(--ct-amber)]',
  },
  failed: {
    label: '生成失败',
    badgeClass: 'border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] text-[var(--ct-red)]',
    dotClass: 'bg-[var(--ct-red)]',
  },
};

export function LabAnchorCard({
  lab,
  isActive,
  isRegenerating = false,
  onOpenLab,
  onRegenerateLab,
}: LabAnchorCardProps) {
  const effectiveStatus: LessonAnchoredLab['status'] = isRegenerating ? 'generating' : lab.status;
  const statusMeta = STATUS_META[effectiveStatus];
  const isGenerating = effectiveStatus === 'generating';
  const isFailedWithoutHtml = effectiveStatus === 'failed' && !lab.html;

  return (
    <div
      data-testid={`lab-anchor-card-${lab.id}`}
      data-lab-status={effectiveStatus}
      data-active={isActive ? 'true' : 'false'}
      className={`my-5 rounded-xl border p-4 transition-colors ${
        isActive
          ? 'border-[var(--ct-accent)]/50 bg-[var(--ct-surface)] ring-1 ring-[var(--ct-accent)]/25'
          : 'border-[var(--ct-border-strong)] bg-[var(--ct-surface)] hover:border-[var(--ct-text-3)]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-accent-ink)]">
              {isGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : effectiveStatus === 'failed' ? (
                <TriangleAlert className="h-3.5 w-3.5 text-[var(--ct-red)]" strokeWidth={1.75} />
              ) : (
                <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </span>
            <h4 className="truncate text-sm font-medium text-[var(--ct-text)]">{lab.title}</h4>
            <span
              data-testid={`lab-card-status-${lab.id}`}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
              {effectiveStatus === 'failed' && lab.html ? '待修复' : statusMeta.label}
            </span>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-[var(--ct-text-2)]">{lab.objective}</p>

          {effectiveStatus === 'failed' && lab.lastError ? (
            <p
              data-testid={`lab-card-error-${lab.id}`}
              className="mt-2 rounded-lg border border-[var(--ct-red)]/25 bg-[var(--ct-red-soft)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--ct-red)]"
            >
              {lab.lastError}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {effectiveStatus === 'failed' && onRegenerateLab ? (
            <Button
              size="sm"
              variant="primary"
              isDisabled={isRegenerating}
              data-testid={`lab-card-regenerate-${lab.id}`}
              onPress={() => onRegenerateLab(lab.id)}
              className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>重新生成</span>
            </Button>
          ) : null}

          {!isFailedWithoutHtml ? (
            <Button
              size="sm"
              variant={effectiveStatus === 'failed' && onRegenerateLab ? 'outline' : 'primary'}
              data-testid={`lab-card-open-${lab.id}`}
              onPress={() => onOpenLab(lab.id)}
              className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>进入交互式课件</span>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
