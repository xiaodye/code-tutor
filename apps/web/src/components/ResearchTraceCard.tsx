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
      className="group mb-3 rounded-lg bg-[var(--ct-surface-2)]/70 px-3 py-2 text-xs text-[var(--ct-text-2)]"
    >
      <summary
        data-testid="research-trace-summary"
        className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-[var(--ct-text-3)]"
      >
        <span className="flex min-w-0 items-center gap-2">
          {runningCount > 0 ? (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-[var(--ct-accent-ink)]"
              strokeWidth={1.5}
            />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-[var(--ct-text-3)]" strokeWidth={1.5} />
          )}
          <span className="truncate">{summaryLabel}</span>
        </span>
        <span className="shrink-0 font-mono text-xs text-[var(--ct-text-3)] tabular-nums">
          {steps.length} 步
        </span>
      </summary>

      <ul
        data-testid="research-trace-list"
        className="mt-2 space-y-1 border-t border-[var(--ct-border)] pt-2"
      >
        {steps.map((step) => (
          <li
            key={step.stepId}
            data-testid={`research-step-${step.stepId}`}
            data-status={step.status}
            className="flex items-start justify-between gap-2 px-0.5 py-1"
          >
            <div className="flex min-w-0 items-start gap-2">
              {step.kind === 'search' ? (
                <Search
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ct-text-3)]"
                  strokeWidth={1.5}
                />
              ) : (
                <Globe
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ct-text-3)]"
                  strokeWidth={1.5}
                />
              )}
              <div className="min-w-0">
                <div className="truncate font-medium text-[var(--ct-text)]">
                  {step.title ?? step.queryOrUrl}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--ct-text-3)]">
                  {step.domain ? <span className="font-mono">{step.domain}</span> : null}
                  {step.note ? <span>{step.note}</span> : null}
                </div>
              </div>
            </div>

            <span
              className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium ${
                step.status === 'done'
                  ? 'text-[var(--ct-green)]'
                  : step.status === 'skipped'
                    ? 'text-[var(--ct-amber)]'
                    : 'text-[var(--ct-accent-ink)]'
              }`}
            >
              {step.status === 'done' ? (
                <>
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                  <span>完成</span>
                </>
              ) : step.status === 'skipped' ? (
                <>
                  <SkipForward className="h-4 w-4" strokeWidth={1.5} />
                  <span>跳过</span>
                </>
              ) : (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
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
