import { createFileRoute } from '@tanstack/react-router';
import { FlaskConical } from 'lucide-react';
import { useWorkbench } from '../state/workbench-context';

export const Route = createFileRoute('/')({
  component: InteractiveLabStage,
});

function InteractiveLabStage() {
  const { activeDemo, theme } = useWorkbench();

  return (
    <div
      data-testid="stage-view-lab"
      className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--ct-border-strong)] bg-[var(--ct-canvas-bg)] p-8 text-center"
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]">
        <FlaskConical className="h-5 w-5" />
      </div>
      <h1 className="text-base font-semibold text-[var(--ct-text)]">交互式实验课件舞台</h1>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ct-text-2)]">
        安全 iframe 沙箱、离线资产注入（KaTeX / Mermaid / Chart.js）与 window.TutorBridge
        双通道协议将在下一切片接入。
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] text-[var(--ct-text-3)]">
        <span className="rounded-md border border-[var(--ct-border)] bg-[var(--ct-surface)] px-2.5 py-1">
          demo: {activeDemo}
        </span>
        <span className="rounded-md border border-[var(--ct-border)] bg-[var(--ct-surface)] px-2.5 py-1">
          theme: {theme}
        </span>
      </div>
    </div>
  );
}
