import type { ResearchStepRecord, TurnToolCallRecord } from '@code-tutor/shared';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  CircleX,
  Globe,
  Loader2,
  Search,
  SkipForward,
  Wrench,
} from 'lucide-react';
import { useId, useState } from 'react';

type TraceTone = 'done' | 'running' | 'skipped' | 'error';

interface TraceToolCall extends TurnToolCallRecord {
  running?: boolean;
}

interface TurnTraceProps {
  researchSteps?: ResearchStepRecord[];
  toolCalls?: TraceToolCall[];
}

function TraceStatus({ tone, label }: { tone: TraceTone; label: string }) {
  const Icon =
    tone === 'error'
      ? CircleX
      : tone === 'skipped'
        ? SkipForward
        : tone === 'running'
          ? Loader2
          : CheckCircle2;
  const toneClass =
    tone === 'error'
      ? 'text-[var(--ct-red)]'
      : tone === 'skipped'
        ? 'text-[var(--ct-amber)]'
        : tone === 'running'
          ? 'text-[var(--ct-accent-ink)]'
          : 'text-[var(--ct-text-3)]';

  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium ${toneClass}`}>
      <Icon
        className={`h-4 w-4 shrink-0 ${tone === 'running' ? 'animate-spin' : ''}`}
        strokeWidth={1.5}
      />
      <span>{label}</span>
    </span>
  );
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) return `${durationMs}ms`;
  return `${(durationMs / 1000).toFixed(durationMs < 10_000 ? 2 : 1)}s`;
}

export function TurnTrace({ researchSteps = [], toolCalls = [] }: TurnTraceProps) {
  const researchIds = new Set(researchSteps.map((step) => step.stepId));
  const tools = toolCalls.filter(
    (toolCall) =>
      !(
        researchIds.has(toolCall.toolCallId) &&
        (toolCall.toolName === 'web_search' || toolCall.toolName === 'fetch_webpage') &&
        !toolCall.isError
      ),
  );
  const toolsById = new Map(toolCalls.map((toolCall) => [toolCall.toolCallId, toolCall]));
  const runningCount =
    researchSteps.filter((step) => step.status === 'running').length +
    tools.filter((toolCall) => toolCall.running).length;
  const skippedCount = researchSteps.filter((step) => step.status === 'skipped').length;
  const failedCount = toolCalls.filter((toolCall) => toolCall.isError).length;
  const totalCount = researchSteps.length + tools.length;
  const hasRunning = runningCount > 0;
  const [open, setOpen] = useState(hasRunning || failedCount > 0);
  const contentId = useId();

  if (totalCount === 0 && toolCalls.length === 0) return null;

  return (
    <div
      data-testid="turn-trace"
      className="mb-3 overflow-hidden rounded-lg bg-[var(--ct-surface-2)]/70"
    >
      <button
        type="button"
        data-testid="turn-trace-toggle"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ct-accent)]"
      >
        <span className="flex min-w-0 items-start gap-2">
          <Activity className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ct-text-3)]" strokeWidth={1.5} />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium text-[var(--ct-text)]">
              <span>执行轨迹</span>
              {hasRunning ? (
                <span className="inline-flex items-center gap-1 text-xs font-normal text-[var(--ct-accent-ink)]">
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                  运行中
                </span>
              ) : null}
            </span>
            <span
              data-testid="turn-trace-summary"
              className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ct-text-3)] tabular-nums"
            >
              {researchSteps.length > 0 ? <span>调研 {researchSteps.length}</span> : null}
              {tools.length > 0 ? <span>工具 {tools.length}</span> : null}
              {skippedCount > 0 ? (
                <span className="text-[var(--ct-amber)]">跳过 {skippedCount}</span>
              ) : null}
              {failedCount > 0 ? (
                <span className="font-medium text-[var(--ct-red)]">失败 {failedCount}</span>
              ) : null}
            </span>
          </span>
        </span>
        <ChevronDown
          className={`mt-0.5 h-4 w-4 shrink-0 text-[var(--ct-text-3)] transition-transform duration-150 ease-[var(--ct-ease)] ${
            open ? 'rotate-180' : ''
          }`}
          strokeWidth={1.5}
        />
      </button>

      <div id={contentId} hidden={!open} className="border-t border-[var(--ct-border)] px-3 pb-3">
        {researchSteps.length > 0 ? (
          <section data-testid="trace-research-section" className="pt-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-[var(--ct-text-2)]">资料调研</h3>
              <span className="font-mono text-xs text-[var(--ct-text-3)] tabular-nums">
                {researchSteps.length} 项
              </span>
            </div>
            <ul className="mt-2 divide-y divide-[var(--ct-border)]">
              {researchSteps.map((step) => {
                const matchingTool = toolsById.get(step.stepId);
                const tone: TraceTone = matchingTool?.isError
                  ? 'error'
                  : step.status === 'running'
                    ? 'running'
                    : step.status === 'skipped'
                      ? 'skipped'
                      : 'done';
                const statusLabel =
                  tone === 'error'
                    ? '失败'
                    : tone === 'running'
                      ? '运行中'
                      : tone === 'skipped'
                        ? '跳过'
                        : '完成';
                const durationMs = matchingTool?.durationMs;
                const StepIcon = step.kind === 'search' ? Search : Globe;
                const title =
                  step.kind === 'search' ? step.queryOrUrl : (step.title ?? step.queryOrUrl);
                const url = step.kind === 'fetch' && step.title ? step.queryOrUrl : null;
                const failureMessage = matchingTool?.errorMessage;

                return (
                  <li
                    key={step.stepId}
                    data-testid={`research-step-${step.stepId}`}
                    data-status={tone}
                    className="py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2">
                        <StepIcon
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ct-text-3)]"
                          strokeWidth={1.5}
                        />
                        <div className="min-w-0">
                          <p className="break-words text-[13px] leading-5 font-medium text-[var(--ct-text)]">
                            {title}
                          </p>
                          {url ? (
                            <p className="mt-1 font-mono text-xs leading-5 break-all text-[var(--ct-text-3)]">
                              {url}
                            </p>
                          ) : null}
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ct-text-3)] tabular-nums">
                            <span>{step.kind === 'search' ? '检索' : '阅读'}</span>
                            {step.resultCount !== undefined ? (
                              <span>{step.resultCount} 条结果</span>
                            ) : null}
                            {step.kind === 'fetch' && step.title && step.domain ? (
                              <span className="font-mono break-all">{step.domain}</span>
                            ) : null}
                            {durationMs !== undefined ? (
                              <span className="font-mono">{formatDuration(durationMs)}</span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <TraceStatus tone={tone} label={statusLabel} />
                    </div>
                    {step.note && tone !== 'done' && !(tone === 'error' && failureMessage) ? (
                      <p
                        className={`mt-2 pl-6 text-xs leading-5 ${
                          tone === 'error' ? 'text-[var(--ct-red)]' : 'text-[var(--ct-amber)]'
                        }`}
                      >
                        {step.note}
                      </p>
                    ) : null}
                    {failureMessage ? (
                      <pre
                        data-testid={`research-step-error-${step.stepId}`}
                        className="mt-2 ml-6 max-h-48 overflow-auto rounded-md bg-[var(--ct-red-soft)] px-2.5 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-[var(--ct-red)]"
                      >
                        {failureMessage}
                      </pre>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {tools.length > 0 ? (
          <section
            data-testid="trace-tool-section"
            className={
              researchSteps.length > 0 ? 'mt-3 border-t border-[var(--ct-border)] pt-3' : 'pt-3'
            }
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-[var(--ct-text-2)]">工具调用</h3>
              <span className="font-mono text-xs text-[var(--ct-text-3)] tabular-nums">
                {tools.length} 项
              </span>
            </div>
            <ul className="mt-2 divide-y divide-[var(--ct-border)]">
              {tools.map((toolCall) => {
                const tone: TraceTone = toolCall.isError
                  ? 'error'
                  : toolCall.running
                    ? 'running'
                    : 'done';
                const statusLabel =
                  tone === 'error' ? '失败' : tone === 'running' ? '运行中' : '完成';

                return (
                  <li
                    key={toolCall.toolCallId}
                    data-testid={`tool-call-${toolCall.toolCallId}`}
                    data-status={tone}
                    className="py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2">
                        <Wrench
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            tone === 'error' ? 'text-[var(--ct-red)]' : 'text-[var(--ct-text-3)]'
                          }`}
                          strokeWidth={1.5}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <code className="font-mono text-xs break-all text-[var(--ct-text-2)]">
                              {toolCall.toolName}
                            </code>
                            {toolCall.durationMs !== undefined ? (
                              <span className="font-mono text-xs text-[var(--ct-text-3)] tabular-nums">
                                {formatDuration(toolCall.durationMs)}
                              </span>
                            ) : null}
                          </div>
                          {!toolCall.isError ? (
                            <p className="mt-1 text-[13px] leading-5 break-words text-[var(--ct-text-2)]">
                              {toolCall.summary}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <TraceStatus tone={tone} label={statusLabel} />
                    </div>
                    {toolCall.isError ? (
                      <pre
                        data-testid={`tool-error-${toolCall.toolCallId}`}
                        className="mt-2 ml-6 max-h-48 overflow-auto rounded-md bg-[var(--ct-red-soft)] px-2.5 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-[var(--ct-red)]"
                      >
                        {toolCall.errorMessage ?? '未记录具体错误信息'}
                      </pre>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
