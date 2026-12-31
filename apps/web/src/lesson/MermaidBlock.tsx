import type { ThemeMode } from '@code-tutor/shared';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';

const noopSubscribe = () => () => {};

/**
 * 判断当前是否运行在浏览器客户端环境，避免 Mermaid 图表在 SSR 阶段执行 DOM 测量导致 Hydration 告警。
 * @returns
 */
function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

interface MermaidBlockProps {
  code: string;
  theme: ThemeMode;
}

export function MermaidBlock({ code, theme }: MermaidBlockProps) {
  const isClient = useIsClient();
  const rawId = useId();
  const [svg, setSvg] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    if (!isClient) return;
    let cancelled = false;
    const renderId = `ct-mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}-${theme}`;

    void (async () => {
      try {
        const mermaidMod = await import('mermaid');
        const mermaid = mermaidMod.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: theme === 'dark' ? 'dark' : 'default',
          fontFamily:
            'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif',
        });
        const result = await mermaid.render(renderId, code.trim());
        if (!cancelled) {
          setSvg(result.svg);
          setRenderError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSvg('');
          setRenderError(err instanceof Error ? err.message : 'Mermaid 图表渲染失败');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [code, isClient, rawId, theme]);

  if (!isClient) {
    return (
      <div
        data-testid="lesson-mermaid-block"
        className="my-4 rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)] p-4 font-mono text-xs text-[var(--ct-text-3)]"
      >
        正在渲染结构示意图...
      </div>
    );
  }

  if (renderError) {
    return (
      <div
        data-testid="lesson-mermaid-block"
        className="my-4 rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)] p-4"
      >
        <div className="mb-2 text-xs text-[var(--ct-amber)]">图表预览降级显示</div>
        <pre className="overflow-x-auto font-mono text-xs text-[var(--ct-text-2)]">
          <code>{code}</code>
        </pre>
      </div>
    );
  }

  return (
    <div
      data-testid="lesson-mermaid-block"
      data-theme={theme}
      className="my-4 overflow-x-auto rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)] p-4 [&_svg]:mx-auto [&_svg]:max-w-full"
    >
      {svg ? (
        <div dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <div className="py-3 text-center font-mono text-xs text-[var(--ct-text-3)]">
          渲染图表中...
        </div>
      )}
    </div>
  );
}
