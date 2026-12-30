import { Button } from '@heroui/react';
import { createFileRoute } from '@tanstack/react-router';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  FlaskConical,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { getDemoDefinition } from '../demos/registry';
import { SandboxFrame } from '../sandbox/SandboxFrame';
import { SANDBOX_DIAGNOSTICS_HTML } from '../sandbox/diagnostics-lab';
import { useWorkbench } from '../state/workbench-context';

interface LabRouteSearch {
  demo?: string;
}

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): LabRouteSearch => ({
    demo: typeof search.demo === 'string' ? search.demo : undefined,
  }),
  component: InteractiveLabStage,
});

function InteractiveLabStage() {
  const { demo } = Route.useSearch();
  const {
    workbenchMode,
    activeDemo,
    theme,
    sessionLabs,
    activeLab,
    selectLab,
    healing,
    handleSandboxRuntimeError,
    manualRetryLabHeal,
    recordSyncState,
    recordMilestone,
  } = useWorkbench();
  const [showSourceModal, setShowSourceModal] = useState(false);

  const isDiagnostics = demo === 'diagnostics';
  const currentDemo = getDemoDefinition(activeDemo);

  const usingGeneratedLab = !isDiagnostics && Boolean(activeLab);
  const labHtml = isDiagnostics
    ? SANDBOX_DIAGNOSTICS_HTML
    : activeLab
      ? activeLab.html
      : currentDemo.html;
  const labTitle = isDiagnostics
    ? 'CodeTutor 安全交互课件沙箱'
    : activeLab
      ? activeLab.title
      : currentDemo.title;
  const frameKey = isDiagnostics ? 'diagnostics' : activeLab ? `lab-${activeLab.id}` : activeDemo;

  return (
    <div data-testid="stage-view-lab" className="relative flex h-full min-h-0 flex-col gap-2.5">
      {workbenchMode === 'live' && sessionLabs.length > 0 ? (
        <div
          data-testid="lab-history-bar"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)] px-3 py-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--ct-text-2)]">
              <FlaskConical className="h-3.5 w-3.5 text-[var(--ct-accent)]" />
              <span>历史课件：</span>
            </span>
            {sessionLabs.map((lab) => {
              const selected = activeLab?.id === lab.id;
              return (
                <Button
                  key={lab.id}
                  size="sm"
                  data-testid={`history-lab-btn-${lab.id}`}
                  variant={selected ? 'primary' : 'outline'}
                  onPress={() => selectLab(lab.id)}
                  className="h-6 rounded-md px-2 text-[11px]"
                >
                  {lab.title}
                </Button>
              );
            })}
          </div>
          {usingGeneratedLab ? (
            <Button
              size="sm"
              variant="ghost"
              data-testid="lab-inspect-source-btn"
              onPress={() => setShowSourceModal(true)}
              className="h-6 gap-1 rounded-md px-2 text-[11px] text-[var(--ct-text-2)]"
            >
              <Code2 className="h-3 w-3" />
              <span>查看源码</span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {usingGeneratedLab && healing.status === 'healing' ? (
        <div
          data-testid="lab-healing-banner"
          className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-[var(--ct-amber)]/40 bg-[var(--ct-amber-soft)] px-3.5 py-2 text-xs text-[var(--ct-amber)]"
        >
          <div className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span className="font-medium">
              {healing.message ||
                `正在自动修复课件（第 ${healing.attempt} / ${healing.maxAttempts} 次）...`}
            </span>
          </div>
          <span className="font-mono text-[11px]">Self-Healing</span>
        </div>
      ) : null}

      {usingGeneratedLab && healing.status === 'healed' ? (
        <div
          data-testid="lab-healed-banner"
          className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-[var(--ct-green)]/35 bg-[var(--ct-green-soft)] px-3.5 py-2 text-xs text-[var(--ct-green)]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{healing.message || '课件运行时错误已自动修复并热替换渲染。'}</span>
          </div>
        </div>
      ) : null}

      {usingGeneratedLab && healing.status === 'failed' ? (
        <div
          data-testid="lab-heal-failed-card"
          className="flex shrink-0 flex-col gap-2 rounded-xl border border-[var(--ct-red)]/40 bg-[var(--ct-red-soft)] p-3.5 text-xs text-[var(--ct-text)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ct-red)]" />
              <div>
                <p className="font-semibold text-[var(--ct-red)]">
                  {healing.circuitBroken
                    ? `自动修复已达上限（${healing.maxAttempts} 次）并熔断降级`
                    : '课件自动修复未成功'}
                </p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--ct-text-2)]">
                  {healing.message || healing.lastRuntimeError?.message}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              data-testid="lab-manual-retry-btn"
              onPress={() => void manualRetryLabHeal()}
              className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>手动重试修复</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              data-testid="lab-view-source-btn"
              onPress={() => setShowSourceModal(true)}
              className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>查看课件源码</span>
            </Button>
          </div>
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        <SandboxFrame
          key={frameKey}
          html={labHtml}
          title={labTitle}
          theme={theme}
          onSyncState={recordSyncState}
          onMilestone={recordMilestone}
          onRuntimeError={
            usingGeneratedLab ? (err) => void handleSandboxRuntimeError(err) : undefined
          }
        />
      </div>

      {showSourceModal && activeLab ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="查看交互课件 HTML 源码"
          data-testid="lab-source-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[82vh] w-full max-w-3xl flex-col rounded-2xl border border-[var(--ct-border-strong)] bg-[var(--ct-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--ct-border)] px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ct-text)]">
                <Code2 className="h-4 w-4 text-[var(--ct-teal)]" />
                <span>课件源码 · {activeLab.title}</span>
              </div>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="关闭源码弹窗"
                onPress={() => setShowSourceModal(false)}
                className="h-7 w-7"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto bg-[var(--ct-code-bg)] p-4 font-mono text-[11.5px] leading-relaxed text-[var(--ct-text)]">
              <code>{activeLab.html}</code>
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}
