import { createFileRoute } from '@tanstack/react-router';
import { Network } from 'lucide-react';

export const Route = createFileRoute('/memory')({
  component: MemoryGraphStage,
});

function MemoryGraphStage() {
  return (
    <div
      data-testid="stage-view-memory"
      className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--ct-border-strong)] bg-[var(--ct-canvas-bg)] p-8 text-center"
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--ct-green-soft)] text-[var(--ct-green)]">
        <Network className="h-5 w-5" />
      </div>
      <h1 className="text-base font-semibold text-[var(--ct-text)]">可审查 FSRS 知识掌握度图谱</h1>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ct-text-2)]">
        以 React Flow
        有向无环图（DAG）可视化概念依赖与红/黄/绿掌握状态，支持追溯错因证据链与手动修正。
      </p>
    </div>
  );
}
