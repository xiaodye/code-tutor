import type { LessonAnchoredLab } from '@warm-tutor/shared';
import { Button } from '@heroui/react';
import { FlaskConical, Loader2, Maximize2, RefreshCw, TriangleAlert } from 'lucide-react';

interface LabAnchorCardProps {
  lab: LessonAnchoredLab;
  isActive: boolean;
  isRegenerating?: boolean;
  /** 是否有对话回合正在流式执行，期间禁用重做入口 */
  regenerateDisabled?: boolean;
  onOpenLab: (labId: string) => void;
  onRegenerateLab?: (labId: string) => void;
}

const STATUS_META: Record<
  LessonAnchoredLab['status'],
  { label: string; badgeClass: string; dotClass: string }
> = {
  ready: {
    label: '可交互',
    badgeClass: 'border-(--ct-green)/30 bg-(--ct-green-soft) text-(--ct-green)',
    dotClass: 'bg-(--ct-green)',
  },
  generating: {
    label: '交互式课件构建中…',
    badgeClass: 'border-(--ct-accent)/30 bg-(--ct-accent-soft) text-(--ct-accent-ink)',
    dotClass: 'bg-(--ct-accent-ink)',
  },
  healing: {
    label: '待更新',
    badgeClass: 'border-(--ct-amber)/30 bg-(--ct-amber-soft) text-(--ct-amber)',
    dotClass: 'bg-(--ct-amber)',
  },
  failed: {
    label: '生成失败',
    badgeClass: 'border-(--ct-red)/30 bg-(--ct-red-soft) text-(--ct-red)',
    dotClass: 'bg-(--ct-red)',
  },
};

export function LabAnchorCard({
  lab,
  isActive,
  isRegenerating = false,
  regenerateDisabled = false,
  onOpenLab,
  onRegenerateLab,
}: LabAnchorCardProps) {
  // 历史 generating 空课件不再有后台任务，按失败入口展示；已保存 HTML 的历史 generating 记录按可用展示
  const effectiveStatus: LessonAnchoredLab['status'] = isRegenerating
    ? 'generating'
    : lab.status === 'generating'
      ? lab.html
        ? 'ready'
        : 'failed'
      : lab.status;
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
          ? 'border-(--ct-accent)/50 bg-(--ct-surface) ring-1 ring-(--ct-accent)/25'
          : 'border-(--ct-border-strong) bg-(--ct-surface) hover:border-(--ct-text-3)'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-(--ct-border) bg-(--ct-surface-2) text-(--ct-accent-ink)">
              {isGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : effectiveStatus === 'failed' ? (
                <TriangleAlert className="h-3.5 w-3.5 text-(--ct-red)" strokeWidth={1.75} />
              ) : (
                <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </span>
            <h4 className="truncate text-sm font-medium text-(--ct-text)">{lab.title}</h4>
            <span
              data-testid={`lab-card-status-${lab.id}`}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
              {effectiveStatus === 'failed' && lab.html ? '待修复' : statusMeta.label}
            </span>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-(--ct-text-2)">{lab.objective}</p>

          {effectiveStatus === 'failed' && lab.lastError ? (
            <p
              data-testid={`lab-card-error-${lab.id}`}
              className="mt-2 rounded-lg border border-(--ct-red)/25 bg-(--ct-red-soft) px-2.5 py-1.5 text-xs leading-relaxed text-(--ct-red)"
            >
              {lab.lastError}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onRegenerateLab ? (
            <Button
              size="sm"
              variant={effectiveStatus === 'failed' ? 'primary' : 'outline'}
              isDisabled={isRegenerating || regenerateDisabled}
              data-testid={`lab-card-regenerate-${lab.id}`}
              onPress={() => onRegenerateLab(lab.id)}
              className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRegenerating ? 'animate-spin' : ''}`}
                strokeWidth={1.5}
              />
              <span>{isRegenerating ? '重新生成中…' : '重新生成'}</span>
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
