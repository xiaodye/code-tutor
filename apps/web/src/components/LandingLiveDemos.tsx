import type { DemoId, ThemeMode } from '@warm-tutor/shared';
import { Link } from '@tanstack/react-router';
import { AlertTriangle, ArrowRight, FlaskConical, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEMO_CATALOG, DEMO_CATALOG_LIST } from '../demos/catalog';
import { SandboxFrame } from '../sandbox/SandboxFrame';
import { useIsClient } from '../state/use-is-client';

/** 落地页实时交互课件预览属性 */
export interface LandingLiveDemosProps {
  /** 当前落地页生效的明暗主题，用于同步到隔离沙箱 */
  theme: ThemeMode;
}

const LAB_HTML_LOADERS: Record<DemoId, () => Promise<string>> = {
  dijkstra: () => import('../demos/dijkstra-lab').then((module) => module.DIJKSTRA_LAB_HTML),
  raft: () => import('../demos/raft-lab').then((module) => module.RAFT_LAB_HTML),
  'event-loop': () =>
    import('../demos/event-loop-lab').then((module) => module.EVENT_LOOP_LAB_HTML),
  'compound-interest': () =>
    import('../demos/compound-interest-lab').then((module) => module.COMPOUND_INTEREST_LAB_HTML),
  'harmonic-motion': () =>
    import('../demos/harmonic-motion-lab').then((module) => module.HARMONIC_MOTION_LAB_HTML),
  'earth-orbit': () =>
    import('../demos/earth-orbit-lab').then((module) => module.EARTH_ORBIT_LAB_HTML),
};

/**
 * 落地页实时交互课件预览：按需加载真实内置课件 HTML，在隔离沙箱中直接运行，
 * 并为当前示例提供进入完整工作台会话的入口。
 * @param props 组件属性
 * @returns
 */
export function LandingLiveDemos({ theme }: LandingLiveDemosProps) {
  const isClient = useIsClient();
  const [activeId, setActiveId] = useState<DemoId>('dijkstra');
  const [labHtmlByDemo, setLabHtmlByDemo] = useState<Partial<Record<DemoId, string>>>({});
  const [failedId, setFailedId] = useState<DemoId | null>(null);

  const activeDemo = DEMO_CATALOG[activeId];
  const activeHtml = labHtmlByDemo[activeId];

  useEffect(() => {
    if (labHtmlByDemo[activeId]) return;
    let cancelled = false;
    LAB_HTML_LOADERS[activeId]()
      .then((html) => {
        if (cancelled) return;
        setLabHtmlByDemo((previous) =>
          previous[activeId] ? previous : { ...previous, [activeId]: html },
        );
      })
      .catch(() => {
        if (!cancelled) setFailedId(activeId);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, labHtmlByDemo]);

  return (
    <div className="overflow-hidden rounded-2xl border border-(--ct-border-strong) bg-(--ct-surface) p-3 sm:p-4">
      <div role="group" aria-label="选择内置交互课件" className="flex flex-wrap gap-1.5">
        {DEMO_CATALOG_LIST.map((demo) => {
          const selected = demo.id === activeId;
          return (
            <button
              key={demo.id}
              type="button"
              aria-pressed={selected}
              data-testid={`landing-live-tab-${demo.id}`}
              onClick={() => {
                setFailedId(null);
                setActiveId(demo.id);
              }}
              className={`inline-flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent) ${
                selected
                  ? 'border-(--ct-border-strong) bg-(--ct-surface-2) text-(--ct-text)'
                  : 'border-transparent text-(--ct-text-2) hover:bg-(--ct-surface-2) hover:text-(--ct-text)'
              }`}
            >
              {demo.shortLabel}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[10px] text-(--ct-accent-ink)">
            {activeDemo.subject} · {activeDemo.category}
          </p>
          <h3 className="mt-1 text-base font-medium text-(--ct-text)">{activeDemo.title}</h3>
          <p className="mt-1 max-w-3xl text-xs leading-6 text-(--ct-text-2)">
            {activeDemo.summary}
          </p>
        </div>
        <Link
          to="/app"
          search={{ demo: activeId }}
          data-testid={`landing-live-open-${activeId}`}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-(--ct-border) bg-(--ct-surface-2) px-3 text-xs font-medium text-(--ct-text) transition-colors hover:border-(--ct-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
        >
          打开完整示例
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Link>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-(--ct-border) bg-(--ct-canvas-bg)">
        {activeHtml ? (
          <div className="h-[560px] sm:h-[640px] lg:h-[720px]">
            <SandboxFrame
              html={activeHtml}
              title={`交互课件预览：${activeDemo.title}`}
              theme={theme}
              testId="landing-live-iframe"
            />
          </div>
        ) : (
          <div
            data-testid="landing-live-placeholder"
            className="flex h-[320px] flex-col items-center justify-center gap-3 px-6 text-center"
          >
            {!isClient ? (
              <>
                <FlaskConical className="h-6 w-6 text-(--ct-text-3)" strokeWidth={1.5} />
                <p className="max-w-md text-xs leading-6 text-(--ct-text-2)">
                  交互课件预览需要浏览器执行
                  JavaScript。你也可以直接打开完整示例，或继续查看下方的内置示例列表。
                </p>
              </>
            ) : failedId === activeId ? (
              <>
                <AlertTriangle className="h-6 w-6 text-(--ct-amber)" strokeWidth={1.5} />
                <p className="max-w-md text-xs leading-6 text-(--ct-text-2)">
                  交互课件加载失败。可以直接打开完整示例进入工作台体验。
                </p>
                <Link
                  to="/app"
                  search={{ demo: activeId }}
                  className="text-xs text-(--ct-accent-ink) hover:underline"
                >
                  打开完整示例
                </Link>
              </>
            ) : (
              <>
                <Loader2
                  className="h-5 w-5 animate-spin text-(--ct-accent-ink) motion-reduce:animate-none"
                  strokeWidth={1.5}
                />
                <p className="text-xs text-(--ct-text-2)">
                  正在加载「{activeDemo.shortLabel}」交互课件…
                </p>
              </>
            )}
          </div>
        )}
      </div>

      <p className="mt-3 text-[11px] leading-5 text-(--ct-text-3)">
        预览运行在隔离沙箱中，可直接单步推演、拖动滑块或修改参数；完整示例还会展示对应活教材、苏格拉底引导与记忆图谱入口。
      </p>
    </div>
  );
}
