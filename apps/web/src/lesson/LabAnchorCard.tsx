import type { LessonAnchoredLab } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { Columns2, FlaskConical, Loader2, Maximize2, TriangleAlert } from 'lucide-react';

interface LabAnchorCardProps {
  lab: LessonAnchoredLab;
  isActive: boolean;
  isCompact: boolean;
  onOpenLab: (labId: string) => void;
  onSplitLab: (labId: string) => void;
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
    label: '交互实验构建中…',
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
    label: '待修复',
    badgeClass: 'border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] text-[var(--ct-red)]',
    dotClass: 'bg-[var(--ct-red)]',
  },
};

export function LabAnchorCard({
  lab,
  isActive,
  isCompact,
  onOpenLab,
  onSplitLab,
}: LabAnchorCardProps) {
  const statusMeta = STATUS_META[lab.status];
  const isGenerating = lab.status === 'generating';

  return (
    <div
      data-testid={`lab-anchor-card-${lab.id}`}
      data-lab-status={lab.status}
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
              ) : lab.status === 'failed' ? (
                <TriangleAlert className="h-3.5 w-3.5 text-[var(--ct-red)]" strokeWidth={1.75} />
              ) : (
                <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </span>
            <h4 className="truncate text-sm font-medium text-[var(--ct-text)]">{lab.title}</h4>
            {lab.version !== undefined ? (
              <span className="rounded border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ct-text-3)]">
                v{lab.version}
              </span>
            ) : null}
            <span
              data-testid={`lab-card-status-${lab.id}`}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-[var(--ct-text-2)]">{lab.objective}</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            data-testid={`lab-card-open-${lab.id}`}
            onPress={() => onOpenLab(lab.id)}
            className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium"
          >
            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>打开实验</span>
          </Button>

          {!isCompact ? (
            <Button
              size="sm"
              variant="outline"
              data-testid={`lab-card-split-${lab.id}`}
              onPress={() => onSplitLab(lab.id)}
              className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <Columns2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>分屏对照</span>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
