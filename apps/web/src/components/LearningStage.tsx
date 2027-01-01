import type { LessonAnchoredLab } from '@warm-tutor/shared';
import { Button } from '@heroui/react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Code2,
  FlaskConical,
  Loader2,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getDemoLesson } from '../demos/demo-lessons';
import { getDemoDefinition } from '../demos/registry';
import { LivingTextbookReader } from '../lesson/LivingTextbookReader';
import { SandboxFrame } from '../sandbox/SandboxFrame';
import { SANDBOX_DIAGNOSTICS_HTML } from '../sandbox/diagnostics-lab';
import { useLayoutStore } from '../state/layout-store';
import { useResolvedTheme } from '../state/theme-store';
import {
  useActiveLab,
  useSessionViewState,
  useStageState,
  useWorkbenchActions,
} from '../state/workbench-provider';

export interface LearningStageProps {
  demo?: string;
}

function LiveEmptyLesson() {
  return (
    <div
      data-testid="lesson-empty-state"
      className="flex h-full flex-col items-center justify-center px-6 text-center"
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-(--ct-border) bg-(--ct-surface) text-(--ct-accent-ink)">
        <BookOpen className="h-5 w-5" strokeWidth={1.5} />
      </div>
      <h2 className="mt-4 text-base font-medium text-(--ct-text)">活教材舞台已就绪</h2>
      <p className="mt-2 max-w-md text-xs leading-relaxed text-(--ct-text-2)">
        在左侧提出任何想深入理解的主题，私教将在这里沉淀结构化活教材与交互式课件。你也可以先体验左侧「内置示例」。
      </p>
    </div>
  );
}

export function LearningStage({ demo }: LearningStageProps) {
  const theme = useResolvedTheme();
  const activeLab = useActiveLab();
  const {
    activeSessionKind,
    activeSessionId,
    activeDemo,
    stageMode,
    setStageMode,
    lessonTocOpen,
    setLessonTocOpen,
    pendingScrollSectionId,
    clearScrollToSection,
    setPendingSelectionQuote,
  } = useSessionViewState(
    useShallow((state) => ({
      activeSessionKind: state.activeSessionKind,
      activeSessionId: state.activeSessionId,
      activeDemo: state.activeDemo,
      stageMode: state.stageMode,
      setStageMode: state.setStageMode,
      lessonTocOpen: state.lessonTocOpen,
      setLessonTocOpen: state.setLessonTocOpen,
      pendingScrollSectionId: state.pendingScrollSectionId,
      clearScrollToSection: state.clearScrollToSection,
      setPendingSelectionQuote: state.setPendingSelectionQuote,
    })),
  );
  const {
    sessionLabs,
    sessionLesson,
    recentLessonChange,
    clearRecentLessonChange,
    selectLab,
    healing,
    regeneratingLabId,
  } = useStageState(
    useShallow((state) => ({
      sessionLabs: state.sessionLabs,
      sessionLesson: state.sessionLesson,
      recentLessonChange: state.recentLessonChange,
      clearRecentLessonChange: state.clearRecentLessonChange,
      selectLab: state.selectLab,
      healing: state.healing,
      regeneratingLabId: state.regeneratingLabId,
    })),
  );
  const {
    handleSandboxRuntimeError,
    manualRetryLabHeal,
    regenerateLab,
    recordSyncState,
    recordMilestone,
  } = useWorkbenchActions();
  const [showSourceModal, setShowSourceModal] = useState(false);
  const stageOpen = useLayoutStore((state) => state.stageOpen);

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
    ? 'WarmTutor 安全交互课件沙箱'
    : activeLab
      ? activeLab.title
      : currentDemo.title;
  const frameKey = isDiagnostics
    ? 'diagnostics'
    : activeLab
      ? `lab-${activeLab.id}-${activeLab.updatedAt}`
      : activeDemo;

  const effectiveMode = isDiagnostics ? 'lab' : stageMode;

  const isGeneratingLabPlaceholder =
    activeLab !== null &&
    (activeLab.status === 'generating' || regeneratingLabId === activeLab.id) &&
    !activeLab.html;
  const isFailedLabPlaceholder = activeLab?.status === 'failed' && !activeLab.html;
  const showsLabSandbox = !isGeneratingLabPlaceholder && !isFailedLabPlaceholder;

  const readerSessionKey =
    activeSessionKind === 'demo' ? `demo-${activeDemo}` : `live-${activeSessionId ?? 'empty'}`;

  // 阅读器与课件面板都常驻挂载，只切换可见性；会话或课件内容变化时才由 frameKey 重建 iframe
  const hasLabForStage = isDiagnostics || activeSessionKind === 'demo' || activeLab !== null;
  const labPaneMounted = effectiveMode === 'lab' || (hasLabForStage && showsLabSandbox);
  const labVisible = effectiveMode === 'lab' && stageOpen;
  const readingVisible = effectiveMode === 'reading' && stageOpen;

  const anchoredLabs: LessonAnchoredLab[] =
    activeSessionKind === 'demo'
      ? [
          {
            id: `demo-lab-${activeDemo}`,
            sectionId: demoLesson.labSectionId,
            title: currentDemo.title,
            objective: currentDemo.summary,
            status: 'ready',
            html: currentDemo.html,
          },
        ]
      : sessionLabs.map((lab) => ({
          id: lab.id,
          sectionId: lab.sectionId || 'lab',
          title: lab.title,
          objective: lab.objective || '交互式课件',
          status: lab.status,
          lastError: lab.lastError,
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

  const showPersistedFailedBanner =
    usingGeneratedLab &&
    activeLab?.status === 'failed' &&
    Boolean(activeLab.html) &&
    healing.status === 'idle';

  const hasLabTopStrip =
    (activeSessionKind === 'live' && sessionLabs.length > 0) ||
    (usingGeneratedLab && healing.status !== 'idle') ||
    showPersistedFailedBanner;

  const renderSandboxPane = (visible: boolean) => (
    <div
      data-testid="sandbox-stage-pane"
      data-lab-pane-visible={visible ? 'true' : 'false'}
      aria-hidden={visible ? undefined : true}
      className={`absolute inset-0 flex min-h-0 flex-col ${
        visible ? '' : 'pointer-events-none invisible'
      }`}
    >
      {hasLabTopStrip ? (
        <div className="flex shrink-0 flex-col gap-2 border-b border-(--ct-border) bg-(--ct-surface) px-4 py-2">
          {activeSessionKind === 'live' && sessionLabs.length > 0 ? (
            <div
              data-testid="lab-history-bar"
              className="flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 text-(--ct-text-2)">
                  <FlaskConical className="h-3.5 w-3.5 text-(--ct-text-3)" strokeWidth={1.5} />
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
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid="lab-inspect-source-btn"
                    onPress={() => setShowSourceModal(true)}
                    className="h-7 gap-2 rounded-lg px-2 text-xs text-(--ct-text-2) hover:text-(--ct-text)"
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
              className="flex items-center justify-between gap-2 rounded-lg border border-(--ct-amber)/30 bg-(--ct-amber-soft) px-3 py-2 text-xs text-(--ct-amber)"
            >
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                <span className="font-medium tabular-nums">
                  {healing.message ||
                    `正在自动修复课件（第 ${healing.attempt} / ${healing.maxAttempts} 次）`}
                </span>
              </div>
              <span className="font-mono text-xs text-(--ct-amber)">Self-Healing</span>
            </div>
          ) : null}

          {usingGeneratedLab && healing.status === 'healed' ? (
            <div
              data-testid="lab-healed-banner"
              className="flex items-center justify-between gap-2 rounded-lg border border-(--ct-green)/30 bg-(--ct-green-soft) px-3 py-2 text-xs text-(--ct-green)"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                <span>{healing.message || '课件运行时错误已自动修复并热替换渲染'}</span>
              </div>
            </div>
          ) : null}

          {showPersistedFailedBanner && activeLab ? (
            <div
              data-testid="lab-persisted-failed-card"
              className="flex flex-col gap-3 rounded-lg border border-(--ct-red)/30 bg-(--ct-red-soft) p-3 text-xs text-(--ct-text)"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-(--ct-red)"
                  strokeWidth={1.5}
                />
                <div>
                  <p className="font-medium text-(--ct-red)">交互式课件最近一次修复未成功</p>
                  <p className="mt-1 text-xs leading-relaxed text-(--ct-text-2)">
                    {activeLab.lastError ||
                      '可点击「重新生成」重新构建交互式课件，或查看源码排查。'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  isDisabled={regeneratingLabId === activeLab.id}
                  data-testid="lab-regenerate-btn"
                  onPress={() => void regenerateLab(activeLab.id)}
                  className="h-8 gap-2 rounded-lg px-3 text-xs font-medium"
                >
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>重新生成</span>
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

          {usingGeneratedLab && healing.status === 'failed' ? (
            <div
              data-testid="lab-heal-failed-card"
              className="flex flex-col gap-3 rounded-lg border border-(--ct-red)/30 bg-(--ct-red-soft) p-3 text-xs text-(--ct-text)"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-(--ct-red)"
                  strokeWidth={1.5}
                />
                <div>
                  <p className="font-medium text-(--ct-red) tabular-nums">
                    {healing.circuitBroken
                      ? `自动修复已达上限（${healing.maxAttempts} 次）并熔断降级`
                      : '课件自动修复未成功'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-(--ct-text-2)">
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
                {activeLab ? (
                  <Button
                    size="sm"
                    variant="outline"
                    isDisabled={regeneratingLabId === activeLab.id}
                    data-testid="lab-regenerate-btn"
                    onPress={() => void regenerateLab(activeLab.id)}
                    className="h-8 gap-2 rounded-lg px-3 text-xs font-medium"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>重新生成</span>
                  </Button>
                ) : null}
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
        {isGeneratingLabPlaceholder ? (
          <div
            data-testid="lab-generating-view"
            className="flex h-full flex-col items-center justify-center bg-(--ct-canvas-bg) px-6 text-center"
          >
            <Loader2 className="h-7 w-7 animate-spin text-(--ct-accent-ink)" strokeWidth={1.75} />
            <h3 className="mt-4 text-sm font-medium text-(--ct-text)">
              交互式课件构建中…（{activeLab.title}）
            </h3>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-(--ct-text-2)">
              后台独立模型子调用正在生成交互式课件沙箱，就绪后将在此处自动无缝呈现，无需手动刷新。
            </p>
          </div>
        ) : isFailedLabPlaceholder ? (
          <div
            data-testid="lab-generation-failed-view"
            className="flex h-full flex-col items-center justify-center bg-(--ct-canvas-bg) px-6 text-center"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-(--ct-red)/30 bg-(--ct-red-soft) text-(--ct-red)">
              <AlertTriangle className="h-5 w-5" strokeWidth={1.5} />
            </div>
            <h3 className="mt-4 text-sm font-medium text-(--ct-text)">
              交互式课件生成失败（{activeLab.title}）
            </h3>
            <p
              data-testid="lab-generation-failed-reason"
              className="mt-2 max-w-lg text-xs leading-relaxed text-(--ct-text-2)"
            >
              {activeLab.lastError || '模型输出未通过 HTML 完整性校验，已阻止残次页面渲染。'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <Button
                size="sm"
                variant="primary"
                isDisabled={regeneratingLabId === activeLab.id}
                data-testid="lab-regenerate-btn"
                onPress={() => void regenerateLab(activeLab.id)}
                className="h-8 gap-2 rounded-lg px-4 text-xs font-medium"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>重新生成</span>
              </Button>
            </div>
          </div>
        ) : (
          <SandboxFrame
            key={frameKey}
            html={labHtml}
            title={labTitle}
            theme={theme}
            onSyncState={recordSyncState}
            // 常驻 iframe 隐藏后内部计时器仍可能触发里程碑；仅课件可见时响应，避免阅读时后台唤起私教回合
            onMilestone={labVisible ? recordMilestone : undefined}
            onRuntimeError={
              usingGeneratedLab ? (err) => void handleSandboxRuntimeError(err) : undefined
            }
          />
        )}
      </div>
    </div>
  );

  const activeLessonDoc = activeSessionKind === 'demo' ? demoLesson.document : sessionLesson;

  return (
    <div
      data-testid="stage-view-lab"
      data-stage-mode={effectiveMode}
      className="relative flex h-full min-h-0 flex-col"
    >
      {activeLessonDoc ? (
        <div
          data-testid="reading-stage-pane"
          data-stage-pane-visible={readingVisible ? 'true' : 'false'}
          aria-hidden={readingVisible ? undefined : true}
          className={`absolute inset-0 flex min-h-0 flex-col ${
            readingVisible ? '' : 'pointer-events-none invisible'
          }`}
        >
          <LivingTextbookReader
            key={readerSessionKey}
            lesson={activeLessonDoc}
            labs={anchoredLabs}
            activeLabId={activeAnchoredLabId}
            theme={theme}
            tocOpen={lessonTocOpen}
            onCloseToc={() => setLessonTocOpen(false)}
            scrollToSectionId={pendingScrollSectionId}
            onSectionScrolled={clearScrollToSection}
            onOpenLab={handleOpenLab}
            regeneratingLabId={activeSessionKind === 'live' ? regeneratingLabId : null}
            onRegenerateLab={
              activeSessionKind === 'live' ? (id) => void regenerateLab(id) : undefined
            }
            recentChange={activeSessionKind === 'live' ? recentLessonChange : null}
            onDismissRecentChange={clearRecentLessonChange}
            onQuoteSelection={activeSessionKind === 'live' ? setPendingSelectionQuote : undefined}
          />
        </div>
      ) : readingVisible ? (
        <LiveEmptyLesson />
      ) : null}

      {labPaneMounted ? renderSandboxPane(labVisible) : null}

      {showSourceModal && activeLab ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="查看交互课件 HTML 源码"
          data-testid="lab-source-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-(--ct-border-strong) bg-(--ct-surface)">
            <div className="flex items-center justify-between border-b border-(--ct-border) px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-medium text-(--ct-text)">
                <Code2 className="h-4 w-4 text-(--ct-text-2)" strokeWidth={1.5} />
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
            <pre className="min-h-0 flex-1 overflow-auto bg-(--ct-code-bg) p-4 font-mono text-xs leading-relaxed text-(--ct-text)">
              <code>{activeLab.html}</code>
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}
