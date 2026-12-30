import type { SourceTreeNode } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { createFileRoute } from '@tanstack/react-router';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  HardDrive,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { tokenizeCodeLine } from '../source/syntax-highlight';
import { useSourceWorkspace } from '../source/useSourceWorkspace';

export const Route = createFileRoute('/source')({
  component: SourceCodeStage,
});

const TOKEN_CLASS_MAP = {
  plain: 'text-[var(--ct-text)]',
  keyword: 'font-medium text-[var(--ct-accent)]',
  string: 'text-[var(--ct-green)]',
  comment: 'italic text-[var(--ct-text-3)]',
  number: 'text-[var(--ct-amber)]',
  type: 'text-[var(--ct-teal)]',
} as const;

const SYMBOL_BADGE_MAP: Record<string, string> = {
  function: 'fn',
  class: 'cls',
  interface: 'iface',
  type: 'type',
  enum: 'enum',
  method: 'mth',
  variable: 'var',
  heading: 'H',
};

function TreeItem({
  node,
  depth,
  selectedPath,
  onSelectFile,
}: {
  node: SourceTreeNode;
  depth: number;
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(depth < 2);

  if (node.kind === 'directory') {
    return (
      <div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs text-[var(--ct-text-2)] hover:bg-[var(--ct-surface-2)] hover:text-[var(--ct-text)]"
        >
          {expanded ? (
            <ChevronDown className="h-3 w-3 shrink-0" />
          ) : (
            <ChevronRight className="h-3 w-3 shrink-0" />
          )}
          {expanded ? (
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--ct-amber)]" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--ct-amber)]" />
          )}
          <span className="truncate">{node.name}</span>
        </button>
        {expanded && node.children ? (
          <div>
            {node.children.map((child) => (
              <TreeItem
                key={child.path}
                node={child}
                depth={depth + 1}
                selectedPath={selectedPath}
                onSelectFile={onSelectFile}
              />
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  const isSelected = selectedPath === node.path;
  return (
    <button
      type="button"
      data-testid={`source-file-${node.path}`}
      onClick={() => onSelectFile(node.path)}
      style={{ paddingLeft: `${depth * 12 + 22}px` }}
      className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs ${
        isSelected
          ? 'bg-[var(--ct-accent-soft)] font-medium text-[var(--ct-accent)]'
          : 'text-[var(--ct-text-2)] hover:bg-[var(--ct-surface-2)] hover:text-[var(--ct-text)]'
      }`}
    >
      <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
      <span className="truncate">{node.name}</span>
    </button>
  );
}

function SourceCodeStage() {
  const {
    workspaces,
    activeWorkspace,
    selectWorkspace,
    tree,
    fileContent,
    symbols,
    highlightedRange,
    openFile,
    mountLocalDirectory,
    importGithubRepo,
    activeJob,
    loading,
    error,
  } = useSourceWorkspace();

  const [localPath, setLocalPath] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [importTab, setImportTab] = useState<'local' | 'github'>('local');

  const handleLocalMount = (e: FormEvent) => {
    e.preventDefault();
    if (!localPath.trim()) return;
    void mountLocalDirectory(localPath);
  };

  const handleGithubImport = (e: FormEvent) => {
    e.preventDefault();
    if (!githubUrl.trim()) return;
    void importGithubRepo(githubUrl);
  };

  const statusText = (() => {
    if (!activeWorkspace) return null;
    if (activeWorkspace.status === 'queued') return '排队中 (BullMQ)';
    if (activeWorkspace.status === 'cloning') {
      return `克隆中 ${activeJob ? `${activeJob.progress}%` : ''}`.trim();
    }
    if (activeWorkspace.status === 'ready') return `就绪 · ${activeWorkspace.fileCount} 文件`;
    return `失败 · ${activeWorkspace.errorMessage ?? '拉取失败'}`;
  })();

  return (
    <div data-testid="stage-view-source" className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-0.5 text-xs">
              <button
                type="button"
                data-testid="source-mode-local"
                onClick={() => setImportTab('local')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                  importTab === 'local'
                    ? 'bg-[var(--ct-surface)] text-[var(--ct-text)] shadow-xs'
                    : 'text-[var(--ct-text-2)]'
                }`}
              >
                <HardDrive className="h-3 w-3" />
                <span>挂载本地目录</span>
              </button>
              <button
                type="button"
                data-testid="source-mode-github"
                onClick={() => setImportTab('github')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                  importTab === 'github'
                    ? 'bg-[var(--ct-surface)] text-[var(--ct-text)] shadow-xs'
                    : 'text-[var(--ct-text-2)]'
                }`}
              >
                <GitBranch className="h-3 w-3" />
                <span>导入 GitHub 仓库</span>
              </button>
            </div>

            {workspaces.length > 0 ? (
              <select
                aria-label="选择源码工作区"
                data-testid="workspace-selector"
                value={activeWorkspace?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value) void selectWorkspace(e.target.value);
                }}
                className="h-7 max-w-[200px] truncate rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2 text-xs text-[var(--ct-text)] focus:border-[var(--ct-accent)] focus:outline-none"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.kind === 'github' ? 'GitHub: ' : '本地: '}
                    {ws.name}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {activeWorkspace && statusText ? (
            <div
              data-testid="github-import-status"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                activeWorkspace.status === 'ready'
                  ? 'border-[var(--ct-green)]/35 bg-[var(--ct-green-soft)] text-[var(--ct-green)]'
                  : activeWorkspace.status === 'failed'
                    ? 'border-[var(--ct-red)]/35 bg-[var(--ct-red-soft)] text-[var(--ct-red)]'
                    : 'border-[var(--ct-amber)]/35 bg-[var(--ct-amber-soft)] text-[var(--ct-amber)]'
              }`}
            >
              {activeWorkspace.status === 'ready' ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : activeWorkspace.status === 'failed' ? (
                <AlertCircle className="h-3 w-3" />
              ) : (
                <Loader2 className="h-3 w-3 animate-spin" />
              )}
              <span>{statusText}</span>
            </div>
          ) : null}
        </div>

        {importTab === 'local' ? (
          <form onSubmit={handleLocalMount} className="flex items-center gap-2">
            <input
              type="text"
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              placeholder="输入受控本地源码或 Markdown 目录绝对路径（如 /path/to/repo）"
              data-testid="mount-local-input"
              className="h-8 flex-1 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 font-mono text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] focus:border-[var(--ct-accent)] focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              variant="primary"
              data-testid="mount-local-btn"
              className="h-8 rounded-lg px-3 text-xs"
            >
              挂载目录
            </Button>
          </form>
        ) : (
          <form onSubmit={handleGithubImport} className="flex items-center gap-2">
            <input
              type="url"
              value={githubUrl}
              onChange={(e) => setGithubUrl(e.target.value)}
              placeholder="粘贴公开 GitHub 仓库链接（如 https://github.com/owner/repo）"
              data-testid="import-github-input"
              className="h-8 flex-1 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 font-mono text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] focus:border-[var(--ct-accent)] focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              variant="primary"
              data-testid="import-github-btn"
              className="h-8 rounded-lg px-3 text-xs"
            >
              异步浅克隆
            </Button>
          </form>
        )}

        {error ? (
          <p
            data-testid="source-error-banner"
            className="rounded-lg border border-[var(--ct-red)]/35 bg-[var(--ct-red-soft)] px-3 py-1.5 text-xs text-[var(--ct-red)]"
          >
            {error}
          </p>
        ) : null}
      </div>

      {!activeWorkspace || activeWorkspace.status !== 'ready' ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--ct-border-strong)] bg-[var(--ct-code-bg)] p-8 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--ct-teal-soft)] text-[var(--ct-teal)]">
            {activeWorkspace &&
            (activeWorkspace.status === 'queued' || activeWorkspace.status === 'cloning') ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Code2 className="h-5 w-5" />
            )}
          </div>
          <h1 className="text-base font-semibold text-[var(--ct-text)]">源码对照与 AST 符号舞台</h1>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ct-text-2)]">
            {activeWorkspace?.status === 'queued' || activeWorkspace?.status === 'cloning'
              ? `BullMQ 后台 Worker 正在浅克隆 ${activeWorkspace.name}（不会阻塞左侧私教对话）...`
              : '支持安全挂载本地代码目录与异步拉取公开 GitHub 仓库，按「目录树 → AST 符号大纲 → 行号定位」配合私教精读源码。'}
          </p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[240px_1fr]">
          <aside className="flex min-h-0 flex-col gap-2.5 overflow-hidden">
            <div
              data-testid="source-file-tree"
              className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)]"
            >
              <div className="border-b border-[var(--ct-border)] px-3 py-2 text-[11px] font-semibold text-[var(--ct-text-2)]">
                受控目录树 · {activeWorkspace.name}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {tree.length === 0 ? (
                  <p className="p-2 text-xs text-[var(--ct-text-3)]">目录为空或已被过滤</p>
                ) : (
                  tree.map((node) => (
                    <TreeItem
                      key={node.path}
                      node={node}
                      depth={0}
                      selectedPath={fileContent?.path ?? null}
                      onSelectFile={(path) => void openFile(path)}
                    />
                  ))
                )}
              </div>
            </div>

            <div
              data-testid="source-symbol-outline"
              className="flex max-h-[220px] min-h-[120px] flex-col overflow-hidden rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--ct-border)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ct-text-2)]">
                <span className="flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-[var(--ct-teal)]" />
                  <span>AST 符号大纲</span>
                </span>
                {symbols ? (
                  <span
                    data-testid="ast-cache-badge"
                    className="rounded-full border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ct-text-3)]"
                  >
                    {symbols.cached ? 'Redis 命中' : 'AST 解析'}
                  </span>
                ) : null}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {!symbols || symbols.symbols.length === 0 ? (
                  <p className="p-2 text-[11px] text-[var(--ct-text-3)]">
                    打开源码文件后自动展示函数 / 类 / 接口符号大纲
                  </p>
                ) : (
                  symbols.symbols.map((sym) => (
                    <button
                      key={`${sym.kind}-${sym.name}-${sym.line}`}
                      type="button"
                      data-testid={`ast-symbol-${sym.name}`}
                      onClick={() =>
                        void openFile(symbols.path, {
                          startLine: sym.line,
                          endLine: sym.endLine,
                        })
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11.5px] hover:bg-[var(--ct-surface-2)]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="rounded bg-[var(--ct-teal-soft)] px-1 font-mono text-[10px] text-[var(--ct-teal)]">
                          {SYMBOL_BADGE_MAP[sym.kind] ?? sym.kind}
                        </span>
                        <span className="truncate text-[var(--ct-text)]">{sym.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--ct-text-3)]">
                        L{sym.line}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </aside>

          <section
            data-testid="source-code-viewer"
            className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--ct-border)] bg-[var(--ct-code-bg)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--ct-border)] bg-[var(--ct-surface)] px-3.5 py-2 text-xs">
              <span className="font-mono font-medium text-[var(--ct-text)]">
                {fileContent ? fileContent.path : '未选择文件'}
              </span>
              {fileContent ? (
                <span className="font-mono text-[11px] text-[var(--ct-text-3)]">
                  {fileContent.language} · {fileContent.totalLines} 行
                  {highlightedRange
                    ? ` · 高亮 L${highlightedRange.startLine}-L${highlightedRange.endLine}`
                    : ''}
                </span>
              ) : null}
            </div>

            <div className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs leading-6">
              {loading && !fileContent ? (
                <div className="flex items-center gap-2 text-[var(--ct-text-3)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>正在读取源码...</span>
                </div>
              ) : !fileContent ? (
                <p className="text-[var(--ct-text-3)]">
                  点击左侧目录树中的文件，或在私教回答中点击源码引用链接即可跳转高亮。
                </p>
              ) : (
                <div className="min-w-max">
                  {fileContent.lines.map((line) => {
                    const isHighlighted =
                      highlightedRange !== null &&
                      line.lineNumber >= highlightedRange.startLine &&
                      line.lineNumber <= highlightedRange.endLine;
                    const tokens = tokenizeCodeLine(line.text, fileContent.language);
                    return (
                      <div
                        key={line.lineNumber}
                        data-line-number={line.lineNumber}
                        data-highlighted={isHighlighted ? 'true' : 'false'}
                        className={`flex gap-3 rounded px-2 ${
                          isHighlighted
                            ? 'border-l-2 border-[var(--ct-accent)] bg-[var(--ct-accent-soft)]'
                            : 'hover:bg-[var(--ct-surface)]/50'
                        }`}
                      >
                        <span className="w-8 shrink-0 select-none text-right text-[var(--ct-text-3)]">
                          {line.lineNumber}
                        </span>
                        <span className="whitespace-pre">
                          {tokens.map((tok, idx) => (
                            <span key={idx} className={TOKEN_CLASS_MAP[tok.kind]}>
                              {tok.text}
                            </span>
                          ))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
