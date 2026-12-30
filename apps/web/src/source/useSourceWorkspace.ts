import {
  SourceFileContentSchema,
  SourceSymbolsResponseSchema,
  SourceWorkspaceSchema,
  type SourceFileContent,
  type SourceSymbolsResponse,
  type SourceTreeNode,
  type SourceWorkspace,
} from '@code-tutor/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkbench } from '../state/workbench-context';

/** 源码对照舞台 Hook 对外暴露的状态与操作接口 */
export interface UseSourceWorkspaceResult {
  /** 已注册的全部源码工作区列表 */
  workspaces: SourceWorkspace[];
  /** 当前选中的源码工作区 */
  activeWorkspace: SourceWorkspace | null;
  /** 选中某个源码工作区 */
  selectWorkspace: (id: string) => Promise<void>;
  /** 当前工作区的受控目录树 */
  tree: SourceTreeNode[];
  /** 当前打开的源码文件内容 */
  fileContent: SourceFileContent | null;
  /** 当前打开文件的 AST 符号大纲（含 Redis 缓存命中标记） */
  symbols: SourceSymbolsResponse | null;
  /** 高亮定位行号区间（支持从对话引用或 AST 符号点击跳转） */
  highlightedRange: { startLine: number; endLine: number } | null;
  /** 打开工作区内的目标文件并可选定位高亮行区间 */
  openFile: (path: string, range?: { startLine: number; endLine: number }) => Promise<void>;
  /** 挂载受控本地目录 */
  mountLocalDirectory: (path: string, name?: string) => Promise<void>;
  /** 是否正在加载目录或文件 */
  loading: boolean;
  /** 可读错误提示 */
  error: string | null;
}

/**
 * 管理右侧「源码对照」舞台的本地工作区挂载、受控目录树、AST 符号大纲（Redis 缓存）
 * 以及来自左侧私教对话的源码引用一键定位高亮。
 * @returns
 */
export function useSourceWorkspace(): UseSourceWorkspaceResult {
  const {
    activeSessionId,
    activeWorkspaceId,
    setActiveWorkspaceId,
    pendingCitation,
    clearPendingCitation,
  } = useWorkbench();

  const [workspaces, setWorkspaces] = useState<SourceWorkspace[]>([]);
  const [tree, setTree] = useState<SourceTreeNode[]>([]);
  const [fileContent, setFileContent] = useState<SourceFileContent | null>(null);
  const [symbols, setSymbols] = useState<SourceSymbolsResponse | null>(null);
  const [highlightedRange, setHighlightedRange] = useState<{
    startLine: number;
    endLine: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initialWorkspaceIdRef = useRef<string | null>(activeWorkspaceId);

  const loadWorkspaceTree = useCallback(async (workspaceId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/sources/workspaces/${workspaceId}/tree`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errBody.message || '加载目录树失败');
      }
      const data = (await res.json()) as { tree: SourceTreeNode[] };
      setTree(data.tree);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载目录树失败');
      setTree([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const openFileInWorkspace = useCallback(
    async (workspaceId: string, path: string, range?: { startLine: number; endLine: number }) => {
      setLoading(true);
      setError(null);
      try {
        const [fileRes, symRes] = await Promise.all([
          fetch(`/api/sources/workspaces/${workspaceId}/file?path=${encodeURIComponent(path)}`),
          fetch(`/api/sources/workspaces/${workspaceId}/symbols?path=${encodeURIComponent(path)}`),
        ]);
        if (!fileRes.ok) {
          const errBody = (await fileRes.json().catch(() => ({}))) as { message?: string };
          throw new Error(errBody.message || '读取源码文件失败');
        }
        const parsedFile = SourceFileContentSchema.parse(await fileRes.json());
        setFileContent(parsedFile);
        if (symRes.ok) {
          setSymbols(SourceSymbolsResponseSchema.parse(await symRes.json()));
        } else {
          setSymbols(null);
        }
        setHighlightedRange(range ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : '读取源码失败');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const selectWorkspace = useCallback(
    async (id: string) => {
      setActiveWorkspaceId(id);
      setFileContent(null);
      setSymbols(null);
      setHighlightedRange(null);

      if (activeSessionId) {
        void fetch(`/api/sessions/${activeSessionId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ activeWorkspaceId: id }),
        }).catch(() => {});
      }

      const target = workspaces.find((w) => w.id === id);
      if (!target || target.status === 'ready') {
        await loadWorkspaceTree(id);
      }
    },
    [activeSessionId, loadWorkspaceTree, setActiveWorkspaceId, workspaces],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/sources/workspaces');
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { workspaces: unknown[] };
        const parsed = body.workspaces.map((item) => SourceWorkspaceSchema.parse(item));
        if (cancelled) return;
        setWorkspaces(parsed);
        const initialId = initialWorkspaceIdRef.current;
        const target = initialId ? parsed.find((w) => w.id === initialId) : parsed[0];
        if (!initialId && target) {
          setActiveWorkspaceId(target.id);
        }
        if (target?.status === 'ready') {
          const treeRes = await fetch(`/api/sources/workspaces/${target.id}/tree`);
          if (treeRes.ok && !cancelled) {
            const treeData = (await treeRes.json()) as { tree: SourceTreeNode[] };
            setTree(treeData.tree);
          }
        }
      } catch {
        // Backend may be offline during isolated static E2E tests.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setActiveWorkspaceId]);

  useEffect(() => {
    if (!pendingCitation || !activeWorkspaceId) return;
    const { path, startLine, endLine } = pendingCitation;
    let cancelled = false;
    void (async () => {
      const [fileRes, symRes] = await Promise.all([
        fetch(`/api/sources/workspaces/${activeWorkspaceId}/file?path=${encodeURIComponent(path)}`),
        fetch(
          `/api/sources/workspaces/${activeWorkspaceId}/symbols?path=${encodeURIComponent(path)}`,
        ),
      ]);
      if (cancelled) return;
      if (fileRes.ok) {
        setFileContent(SourceFileContentSchema.parse(await fileRes.json()));
        setHighlightedRange({ startLine, endLine });
      }
      if (symRes.ok) {
        setSymbols(SourceSymbolsResponseSchema.parse(await symRes.json()));
      }
      clearPendingCitation();
    })();
    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceId, clearPendingCitation, pendingCitation]);

  const openFile = useCallback(
    async (path: string, range?: { startLine: number; endLine: number }) => {
      if (!activeWorkspaceId) return;
      await openFileInWorkspace(activeWorkspaceId, path, range);
    },
    [activeWorkspaceId, openFileInWorkspace],
  );

  const mountLocalDirectory = useCallback(
    async (path: string, name?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/sources/local', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            path: path.trim(),
            ...(name?.trim() ? { name: name.trim() } : {}),
            ...(activeSessionId ? { sessionId: activeSessionId } : {}),
          }),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(errBody.message || '挂载本地目录失败');
        }
        const ws = SourceWorkspaceSchema.parse(await res.json());
        setWorkspaces((prev) => [ws, ...prev.filter((item) => item.id !== ws.id)]);
        setActiveWorkspaceId(ws.id);
        setFileContent(null);
        setSymbols(null);
        await loadWorkspaceTree(ws.id);
      } catch (err) {
        setError(err instanceof Error ? err.message : '挂载本地目录失败');
      } finally {
        setLoading(false);
      }
    },
    [activeSessionId, loadWorkspaceTree, setActiveWorkspaceId],
  );

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? null;

  return {
    workspaces,
    activeWorkspace,
    selectWorkspace,
    tree,
    fileContent,
    symbols,
    highlightedRange,
    openFile,
    mountLocalDirectory,
    loading,
    error,
  };
}
