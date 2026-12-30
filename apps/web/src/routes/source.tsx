import { createFileRoute } from '@tanstack/react-router';
import { Code2 } from 'lucide-react';

export const Route = createFileRoute('/source')({
  component: SourceCodeStage,
});

function SourceCodeStage() {
  return (
    <div
      data-testid="stage-view-source"
      className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--ct-border-strong)] bg-[var(--ct-code-bg)] p-8 text-center"
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--ct-teal-soft)] text-[var(--ct-teal)]">
        <Code2 className="h-5 w-5" />
      </div>
      <h1 className="text-base font-semibold text-[var(--ct-text)]">源码对照与 AST 符号舞台</h1>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ct-text-2)]">
        支持安全挂载本地代码目录与异步拉取公开 GitHub 仓库，按「目录树 → AST 符号大纲 →
        行号定位」配合私教精读源码。
      </p>
    </div>
  );
}
