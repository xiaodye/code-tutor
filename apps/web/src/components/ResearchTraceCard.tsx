import type { ResearchStepRecord } from '@code-tutor/shared';
import { CheckCircle2, Globe, Loader2, Search, SkipForward } from 'lucide-react';

interface ResearchTraceCardProps {
  steps: ResearchStepRecord[];
  defaultOpen?: boolean;
}

export function ResearchTraceCard({ steps, defaultOpen }: ResearchTraceCardProps) {
  if (steps.length === 0) return null;

  const doneCount = steps.filter((s) => s.status === 'done').length;
  const skippedCount = steps.filter((s) => s.status === 'skipped').length;
  const runningCount = steps.filter((s) => s.status === 'running').length;

  const summaryLabel =
    runningCount > 0
      ? `正在调研（已完成 ${doneCount}/${steps.length}）`
      : skippedCount > 0
        ? `调研轨迹 · ${doneCount} 项完成，${skippedCount} 项跳过`
        : `调研轨迹 · ${doneCount} 项来源已核验`;

  return (
    <details
      open={defaultOpen ?? runningCount > 0}
      data-testid="research-trace-card"
      className="mb-2 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface)] px-3 py-2 text-xs text-[var(--ct-text-2)]"
    >
      <summary
        data-testid="research-trace-summary"
        className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-[var(--ct-text-2)]"
      >
        <span className="flex min-w-0 items-center gap-2">
          {runningCount > 0 ? (
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ct-accent-ink)]"
              strokeWidth={1.75}
            />
          ) : (
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ct-text-3)]" strokeWidth={1.5} />
          )}
          <span className="truncate">{summaryLabel}</span>
        </span>
        <span className="shrink-0 font-mono text-[11px] text-[var(--ct-text-3)] tabular-nums">
          {steps.length} 步
        </span>
      </summary>

      <ul
        data-testid="research-trace-list"
        className="mt-2 space-y-1.5 border-t border-[var(--ct-border)] pt-2"
      >
        {steps.map((step) => (
          <li
            key={step.stepId}
            data-testid={`research-step-${step.stepId}`}
            data-status={step.status}
            className="flex items-start justify-between gap-2 rounded-md bg-[var(--ct-bg)]/60 px-2.5 py-1.5"
          >
            <div className="flex min-w-0 items-start gap-2">
              {step.kind === 'search' ? (
                <Search
                  className="mt-0.5 h-3 w-3 shrink-0 text-[var(--ct-text-3)]"
                  strokeWidth={1.5}
                />
              ) : (
                <Globe
                  className="mt-0.5 h-3 w-3 shrink-0 text-[var(--ct-text-3)]"
                  strokeWidth={1.5}
                />
              )}
              <div className="min-w-0">
                <div className="truncate font-medium text-[var(--ct-text)]">
                  {step.title ?? step.queryOrUrl}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ct-text-3)]">
                  {step.domain ? <span className="font-mono">{step.domain}</span> : null}
                  {step.note ? <span>{step.note}</span> : null}
                </div>
              </div>
            </div>

            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                step.status === 'done'
                  ? 'bg-[var(--ct-green-soft)] text-[var(--ct-green)]'
                  : step.status === 'skipped'
                    ? 'bg-[var(--ct-amber-soft)] text-[var(--ct-amber)]'
                    : 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent-ink)]'
              }`}
            >
              {step.status === 'done' ? (
                <>
                  <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                  <span>完成</span>
                </>
              ) : step.status === 'skipped' ? (
                <>
                  <SkipForward className="h-3 w-3" strokeWidth={1.5} />
                  <span>跳过</span>
                </>
              ) : (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.5} />
                  <span>进行中</span>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
