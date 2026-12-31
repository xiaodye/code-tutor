import type { LessonAnchoredLab } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { createFileRoute } from '@tanstack/react-router';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Code2,
  FlaskConical,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { getDemoLesson } from '../demos/demo-lessons';
import { getDemoDefinition } from '../demos/registry';
import { LivingTextbookReader } from '../lesson/LivingTextbookReader';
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
  component: LivingTextbookStage,
});

function LivingTextbookStage() {
  const { demo } = Route.useSearch();
  const {
    activeSessionKind,
    activeDemo,
    theme,
    isCompact,
    stageMode,
    setStageMode,
    lessonTocOpen,
    setLessonTocOpen,
    pendingScrollSectionId,
    clearScrollToSection,
    sessionLabs,
    activeLab,
    restoreLabVersion,
    sessionLesson,
    recentLessonChange,
    clearRecentLessonChange,
    setPendingSelectionQuote,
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
  const demoLesson = getDemoLesson(activeDemo);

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
  const frameKey = isDiagnostics
    ? 'diagnostics'
    : activeLab
      ? `lab-${activeLab.id}-v${activeLab.version ?? 1}`
      : activeDemo;

  // 窄屏自动退化为单视图；诊断模式始终直出沙箱
  const effectiveMode = isDiagnostics
    ? 'lab'
    : isCompact && stageMode === 'split'
      ? 'reading'
      : stageMode;

  const anchoredLabs: LessonAnchoredLab[] =
    activeSessionKind === 'demo'
      ? [
          {
            id: `demo-lab-${activeDemo}`,
            sectionId: demoLesson.labSectionId,
            title: currentDemo.title,
            objective: currentDemo.summary,
            status: 'ready',
            version: 1,
            html: currentDemo.html,
          },
        ]
      : sessionLabs.map((lab) => ({
          id: lab.id,
          sectionId: lab.sectionId || 'lab',
          title: lab.title,
          objective: lab.objective || '交互式实验课件',
          status: lab.status,
          version: lab.version ?? 1,
          html: lab.html,
        }));

  const activeAnchoredLabId =
    activeSessionKind === 'demo' ? `demo-lab-${activeDemo}` : (activeLab?.id ?? null);

  const handleOpenLab = (labId: string) => {
    if (activeSessionKind === 'live') {
      selectLab(labId);
    }
    setStageMode('lab');
  };

  const handleSplitLab = (labId: string) => {
    if (activeSessionKind === 'live') {
      selectLab(labId);
    }
    setStageMode(isCompact ? 'lab' : 'split');
  };

  const hasLabTopStrip =
    (activeSessionKind === 'live' && sessionLabs.length > 0) ||
    (usingGeneratedLab && healing.status !== 'idle');

  const renderSandboxPane = () => (
    <div data-testid="sandbox-stage-pane" className="flex h-full min-h-0 flex-1 flex-col">
      {hasLabTopStrip ? (
        <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--ct-border)] bg-[var(--ct-surface)] px-4 py-2">
          {activeSessionKind === 'live' && sessionLabs.length > 0 ? (
            <div
              data-testid="lab-history-bar"
              className="flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 text-[var(--ct-text-2)]">
                  <FlaskConical className="h-3.5 w-3.5 text-[var(--ct-text-3)]" strokeWidth={1.5} />
                  <span>历史课件</span>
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
                      className="h-7 rounded-lg px-2.5 text-xs font-medium"
                    >
                      {lab.title}
                    </Button>
                  );
                })}
              </div>
              {usingGeneratedLab && activeLab ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    data-testid="lab-version-badge"
                    className="rounded border border-[var(--ct-border)] bg-[var(--ct-bg)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ct-text-2)]"
                  >
                    v{activeLab.version ?? 1}
                  </span>
                  {(activeLab.versions?.length ?? 0) > 1 ? (
                    <>
                      <select
                        aria-label="切换课件历史版本"
                        data-testid="lab-version-select"
                        value={activeLab.version ?? 1}
                        onChange={(e) => {
                          const target = Number.parseInt(e.target.value, 10);
                          if (Number.isFinite(target)) {
                            void restoreLabVersion(activeLab.id, target);
                          }
                        }}
                        className="h-7 rounded-md border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2 font-mono text-[11px] text-[var(--ct-text)] focus:border-[var(--ct-accent)] focus:outline-none"
                      >
                        {(activeLab.versions ?? []).map((ver) => (
                          <option key={ver.id} value={ver.version}>
                            v{ver.version} · {ver.summary.slice(0, 14)}
                          </option>
                        ))}
                      </select>
                      {(activeLab.version ?? 1) > 1 ? (
                        <Button
                          size="sm"
                          variant="outline"
                          data-testid="lab-undo-version-btn"
                          onPress={() => void restoreLabVersion(activeLab.id)}
                          className="h-7 gap-1 rounded-lg px-2 text-xs font-medium"
                        >
                          <RotateCcw className="h-3 w-3" strokeWidth={1.5} />
                          <span>回退上一版</span>
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid="lab-inspect-source-btn"
                    onPress={() => setShowSourceModal(true)}
                    className="h-7 gap-2 rounded-lg px-2 text-xs text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
                  >
                    <Code2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>查看源码</span>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {usingGeneratedLab && healing.status === 'healing' ? (
            <div
              data-testid="lab-healing-banner"
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ct-amber)]/30 bg-[var(--ct-amber-soft)] px-3 py-2 text-xs text-[var(--ct-amber)]"
            >
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                <span className="font-medium tabular-nums">
                  {healing.message ||
                    `正在自动修复课件（第 ${healing.attempt} / ${healing.maxAttempts} 次）`}
                </span>
              </div>
              <span className="font-mono text-xs text-[var(--ct-amber)]">Self-Healing</span>
            </div>
          ) : null}

          {usingGeneratedLab && healing.status === 'healed' ? (
            <div
              data-testid="lab-healed-banner"
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ct-green)]/30 bg-[var(--ct-green-soft)] px-3 py-2 text-xs text-[var(--ct-green)]"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                <span>{healing.message || '课件运行时错误已自动修复并热替换渲染'}</span>
              </div>
            </div>
          ) : null}

          {usingGeneratedLab && healing.status === 'failed' ? (
            <div
              data-testid="lab-heal-failed-card"
              className="flex flex-col gap-3 rounded-lg border border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] p-3 text-xs text-[var(--ct-text)]"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ct-red)]"
                  strokeWidth={1.5}
                />
                <div>
                  <p className="font-medium text-[var(--ct-red)] tabular-nums">
                    {healing.circuitBroken
                      ? `自动修复已达上限（${healing.maxAttempts} 次）并熔断降级`
                      : '课件自动修复未成功'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--ct-text-2)]">
                    {healing.message || healing.lastRuntimeError?.message}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  data-testid="lab-manual-retry-btn"
                  onPress={() => void manualRetryLabHeal()}
                  className="h-8 gap-2 rounded-lg px-3 text-xs font-medium"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>手动重试修复</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="lab-view-source-btn"
                  onPress={() => setShowSourceModal(true)}
                  className="h-8 gap-2 rounded-lg px-3 text-xs font-medium"
                >
                  <Code2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>查看课件源码</span>
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        {activeLab?.status === 'generating' && !activeLab.html ? (
          <div
            data-testid="lab-generating-view"
            className="flex h-full flex-col items-center justify-center bg-[var(--ct-canvas-bg)] px-6 text-center"
          >
            <Loader2
              className="h-7 w-7 animate-spin text-[var(--ct-accent-ink)]"
              strokeWidth={1.75}
            />
            <h3 className="mt-4 text-sm font-medium text-[var(--ct-text)]">
              交互实验构建中…（{activeLab.title}）
            </h3>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--ct-text-2)]">
              后台独立模型子调用正在生成交互实验沙箱，就绪后将在此处自动无缝呈现，无需手动刷新。
            </p>
          </div>
        ) : (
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
        )}
      </div>
    </div>
  );

  const renderLiveEmptyLesson = () => (
    <div
      data-testid="lesson-empty-state"
      className="flex h-full flex-col items-center justify-center px-6 text-center"
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)] text-[var(--ct-accent-ink)]">
        <BookOpen className="h-5 w-5" strokeWidth={1.5} />
      </div>
      <h2 className="mt-4 text-base font-medium text-[var(--ct-text)]">活教材舞台已就绪</h2>
      <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--ct-text-2)]">
        在左侧提出任何想深入理解的主题，私教将在这里沉淀结构化活教材与可交互实验。你也可以先体验左侧「内置示例」。
      </p>
    </div>
  );

  const activeLessonDoc = activeSessionKind === 'demo' ? demoLesson.document : sessionLesson;

  return (
    <div
      data-testid="stage-view-lab"
      data-stage-mode={effectiveMode}
      className="relative flex h-full min-h-0 flex-col"
    >
      {effectiveMode === 'reading' ? (
        activeLessonDoc ? (
          <LivingTextbookReader
            lesson={activeLessonDoc}
            labs={anchoredLabs}
            activeLabId={activeAnchoredLabId}
            theme={theme}
            isCompact={isCompact}
            tocOpen={lessonTocOpen}
            onCloseToc={() => setLessonTocOpen(false)}
            scrollToSectionId={pendingScrollSectionId}
            onSectionScrolled={clearScrollToSection}
            onOpenLab={handleOpenLab}
            onSplitLab={handleSplitLab}
            recentChange={activeSessionKind === 'live' ? recentLessonChange : null}
            onDismissRecentChange={clearRecentLessonChange}
            onQuoteSelection={activeSessionKind === 'live' ? setPendingSelectionQuote : undefined}
          />
        ) : (
          renderLiveEmptyLesson()
        )
      ) : null}

      {effectiveMode === 'split' ? (
        <div
          data-testid="lesson-split-container"
          className="flex h-full min-h-0 flex-1 flex-col lg:flex-row"
        >
          <div className="flex min-h-0 min-w-0 flex-1 border-b border-[var(--ct-border)] lg:border-r lg:border-b-0">
            {activeLessonDoc ? (
              <LivingTextbookReader
                lesson={activeLessonDoc}
                labs={anchoredLabs}
                activeLabId={activeAnchoredLabId}
                theme={theme}
                isCompact={isCompact}
                tocOpen={lessonTocOpen}
                onCloseToc={() => setLessonTocOpen(false)}
                scrollToSectionId={pendingScrollSectionId}
                onSectionScrolled={clearScrollToSection}
                onOpenLab={handleOpenLab}
                onSplitLab={handleSplitLab}
                recentChange={activeSessionKind === 'live' ? recentLessonChange : null}
                onDismissRecentChange={clearRecentLessonChange}
                onQuoteSelection={
                  activeSessionKind === 'live' ? setPendingSelectionQuote : undefined
                }
              />
            ) : (
              renderLiveEmptyLesson()
            )}
          </div>
          <div className="flex min-h-0 min-w-0 flex-1">{renderSandboxPane()}</div>
        </div>
      ) : null}

      {effectiveMode === 'lab' ? renderSandboxPane() : null}

      {showSourceModal && activeLab ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="查看交互课件 HTML 源码"
          data-testid="lab-source-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--ct-border-strong)] bg-[var(--ct-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--ct-border)] px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--ct-text)]">
                <Code2 className="h-4 w-4 text-[var(--ct-text-2)]" strokeWidth={1.5} />
                <span>课件源码 · {activeLab.title}</span>
              </div>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="关闭源码弹窗"
                onPress={() => setShowSourceModal(false)}
                className="h-8 w-8 rounded-lg"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </Button>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto bg-[var(--ct-code-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--ct-text)]">
              <code>{activeLab.html}</code>
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}
