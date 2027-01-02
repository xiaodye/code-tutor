import type { LabRuntimeDiagnostic } from '../sandbox/runtime-diagnostic';
import { formatLabRuntimeDiagnostic } from '../sandbox/runtime-diagnostic';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { useState } from 'react';

interface LabRuntimeErrorCardProps {
  /** 当前课件在本渲染版本内最近一次运行时诊断 */
  diagnostic: LabRuntimeDiagnostic;
}

/**
 * 展示课件运行时错误诊断：纯文本可选中、堆栈默认折叠、一键复制完整文本。
 * 组件只读本地诊断，不会主动发送对话消息或触发课件写入。
 */
export function LabRuntimeErrorCard({ diagnostic }: LabRuntimeErrorCardProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'unavailable'>('idle');
  const hasLocation = diagnostic.line !== undefined || diagnostic.col !== undefined;
  const locationParts: string[] = [];
  if (diagnostic.line !== undefined) locationParts.push(`第 ${diagnostic.line} 行`);
  if (diagnostic.col !== undefined) locationParts.push(`第 ${diagnostic.col} 列`);

  const handleCopy = async () => {
    const writeText = navigator.clipboard?.writeText;
    if (!writeText) {
      setCopyState('unavailable');
      return;
    }
    try {
      await writeText.call(navigator.clipboard, formatLabRuntimeDiagnostic(diagnostic));
      setCopyState('copied');
    } catch {
      setCopyState('unavailable');
    }
  };

  return (
    <div
      data-testid="lab-runtime-error-card"
      data-lab-id={diagnostic.labId}
      className="flex flex-col gap-2 rounded-lg border border-(--ct-red)/30 bg-(--ct-red-soft) p-3 text-xs text-(--ct-text)"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-(--ct-red)" strokeWidth={1.5} />
          <div className="min-w-0">
            <p className="font-medium text-(--ct-red)">课件运行时报错</p>
            <p data-testid="lab-runtime-error-title" className="mt-0.5 break-words font-medium">
              {diagnostic.title}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="lab-runtime-error-copy-btn"
          onClick={() => void handleCopy()}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-(--ct-border) bg-(--ct-surface) px-2 text-xs font-medium text-(--ct-text-2) transition-colors hover:bg-(--ct-surface-2) hover:text-(--ct-text)"
        >
          {copyState === 'copied' ? (
            <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
          ) : (
            <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
          <span>{copyState === 'copied' ? '已复制' : '复制诊断'}</span>
        </button>
      </div>

      <pre
        data-testid="lab-runtime-error-message"
        className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-(--ct-text) select-text"
      >
        {diagnostic.message}
      </pre>

      {hasLocation ? (
        <p data-testid="lab-runtime-error-location" className="font-mono text-(--ct-text-3)">
          {locationParts.join('，')}
        </p>
      ) : null}

      {diagnostic.stack ? (
        <details data-testid="lab-runtime-error-stack" className="min-w-0">
          <summary className="cursor-pointer text-(--ct-text-2) select-text">查看堆栈</summary>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-(--ct-text-2) select-text">
            {diagnostic.stack}
          </pre>
        </details>
      ) : null}

      <p className="text-(--ct-text-2)">
        可复制后粘贴到左侧私教对话，补充复现步骤和预期结果；系统不会自动发送修复请求。
      </p>
      {copyState === 'unavailable' ? (
        <p data-testid="lab-runtime-error-copy-status" className="text-(--ct-amber)">
          剪贴板不可用，请手动选择上方文本复制。
        </p>
      ) : null}
      {copyState === 'copied' ? (
        <p data-testid="lab-runtime-error-copy-status" className="text-(--ct-green)">
          已复制完整诊断。
        </p>
      ) : null}
    </div>
  );
}
