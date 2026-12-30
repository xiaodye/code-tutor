import {
  ConceptNodeSchema,
  MASTERY_LABELS,
  MemoryGraphResponseSchema,
  type ConceptNode,
  type MemoryGraphResponse,
  type UpdateConceptNodeInput,
} from '@code-tutor/shared';
import { useCallback, useEffect, useState } from 'react';
import { PREBUILT_DEMO_MEMORY_GRAPH } from './demo-seed';

const LOCAL_DEMO_GRAPH_KEY = 'codetutor.memoryGraph.demo';

/** 记忆图谱加载来源：真实 PostgreSQL 后端或离线免 Key 预置种子 */
export type MemoryGraphSource = 'backend' | 'demo-local';

/** `useMemoryGraph` Hook 对外暴露的状态与操作集合 */
export interface UseMemoryGraphResult {
  /** 当前图谱节点与依赖边数据 */
  graph: MemoryGraphResponse;
  /** 首次拉取图谱是否进行中 */
  loading: boolean;
  /** 当前数据来源模式 */
  sourceMode: MemoryGraphSource;
  /** 当前选中的概念节点（未选中时为 null） */
  selectedNode: ConceptNode | null;
  /** 选中或取消选中指定概念节点 */
  selectNode: (id: string | null) => void;
  /** 手动覆盖掌握度或保存备注是否提交中 */
  saving: boolean;
  /** 最近一次拉取或保存失败的提示信息 */
  error: string | null;
  /** 手动覆盖指定概念节点的掌握度或学习备注并持久化；返回是否保存成功 */
  updateNode: (id: string, input: UpdateConceptNodeInput) => Promise<boolean>;
  /** 重新从后端刷新知识图谱 */
  reload: () => Promise<void>;
}

/**
 * 读取浏览器 localStorage 中暂存的免 Key 预置图谱快照；无效时回退至默认种子数据。
 */
function readLocalDemoGraph(): MemoryGraphResponse {
  if (typeof window === 'undefined') return PREBUILT_DEMO_MEMORY_GRAPH;
  try {
    const raw = window.localStorage.getItem(LOCAL_DEMO_GRAPH_KEY);
    if (!raw) return PREBUILT_DEMO_MEMORY_GRAPH;
    const parsed = MemoryGraphResponseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : PREBUILT_DEMO_MEMORY_GRAPH;
  } catch {
    return PREBUILT_DEMO_MEMORY_GRAPH;
  }
}

/**
 * 将免 Key 离线演示模式下的图谱修正持久化写入浏览器 localStorage。
 */
function writeLocalDemoGraph(graph: MemoryGraphResponse): void {
  try {
    window.localStorage.setItem(LOCAL_DEMO_GRAPH_KEY, JSON.stringify(graph));
  } catch {
    // Ignore localStorage quota/privacy errors.
  }
}

/**
 * 从后端 `/api/memory/graph` 拉取并校验知识图谱；离线或失败时返回 null 以触发预置图谱降级。
 */
async function fetchRemoteGraph(): Promise<MemoryGraphResponse | null> {
  try {
    const response = await fetch('/api/memory/graph', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const parsed = MemoryGraphResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * 管理知识掌握度图谱数据拉取、免 Key 预置图谱降级以及节点手动修正持久化。
 */
export function useMemoryGraph(): UseMemoryGraphResult {
  const [graph, setGraph] = useState<MemoryGraphResponse>(PREBUILT_DEMO_MEMORY_GRAPH);
  const [loading, setLoading] = useState<boolean>(true);
  const [sourceMode, setSourceMode] = useState<MemoryGraphSource>('demo-local');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const applyFetchedGraph = useCallback((remote: MemoryGraphResponse | null) => {
    if (remote && remote.nodes.length > 0) {
      setGraph(remote);
      setSourceMode('backend');
    } else {
      setGraph(readLocalDemoGraph());
      setSourceMode('demo-local');
    }
    setLoading(false);
  }, []);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setError(null);
    const remote = await fetchRemoteGraph();
    applyFetchedGraph(remote);
  }, [applyFetchedGraph]);

  useEffect(() => {
    let active = true;
    void fetchRemoteGraph().then((remote) => {
      if (!active) return;
      applyFetchedGraph(remote);
    });
    return () => {
      active = false;
    };
  }, [applyFetchedGraph]);

  const updateNode = useCallback(
    async (id: string, input: UpdateConceptNodeInput): Promise<boolean> => {
      setSaving(true);
      setError(null);

      try {
        if (sourceMode === 'backend') {
          const response = await fetch(`/api/memory/nodes/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(input),
          });
          if (!response.ok) {
            throw new Error(`保存失败（HTTP ${response.status}）`);
          }
          const updated = ConceptNodeSchema.parse(await response.json());
          setGraph((prev) => ({
            ...prev,
            nodes: prev.nodes.map((n) => (n.id === id ? updated : n)),
          }));
          return true;
        }

        // Offline no-Key demo fallback: update local state and persist in localStorage
        setGraph((prev) => {
          const nextNodes = prev.nodes.map((node) => {
            if (node.id !== id) return node;
            const nextMastery = input.mastery ?? node.mastery;
            const nextNotes = input.notes ?? node.notes;
            const masteryChanged = Boolean(input.mastery && input.mastery !== node.mastery);
            const nextEvidences =
              masteryChanged || input.evidenceNote
                ? [
                    {
                      id: `ev-local-${Date.now()}`,
                      conceptId: id,
                      source: '手动修正',
                      verdict:
                        nextMastery === 'green'
                          ? ('mastered' as const)
                          : nextMastery === 'red'
                            ? ('weak' as const)
                            : ('learning' as const),
                      summary:
                        input.evidenceNote ??
                        `学习者手动将掌握状态调整为「${MASTERY_LABELS[nextMastery]}」`,
                      payload: { previousMastery: node.mastery, nextMastery },
                      createdAt: new Date().toISOString(),
                    },
                    ...node.evidences,
                  ]
                : node.evidences;

            return {
              ...node,
              mastery: nextMastery,
              notes: nextNotes,
              retrievability: masteryChanged
                ? nextMastery === 'green'
                  ? 95
                  : nextMastery === 'red'
                    ? 35
                    : 65
                : node.retrievability,
              evidences: nextEvidences,
            };
          });
          const nextGraph = { ...prev, nodes: nextNodes };
          writeLocalDemoGraph(nextGraph);
          return nextGraph;
        });
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : '保存概念修改失败');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [sourceMode],
  );

  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

  return {
    graph,
    loading,
    sourceMode,
    selectedNode,
    selectNode: setSelectedNodeId,
    saving,
    error,
    updateNode,
    reload: loadGraph,
  };
}
