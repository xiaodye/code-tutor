import {
  ConceptNodeSchema,
  MASTERY_LABELS,
  MemoryGraphResponseSchema,
  type ConceptNode,
  type MemoryGraphResponse,
  type UpdateConceptNodeInput,
} from '@warm-tutor/shared';
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState } from 'react';
import { PREBUILT_DEMO_MEMORY_GRAPH } from './demo-seed';

const LOCAL_DEMO_GRAPH_KEY = 'warm-tutor.memoryGraph.demo';
const MEMORY_GRAPH_CHANGED_EVENT = 'warm-tutor:memory-graph-changed';

/**
 * 统计知识图谱中当前到期或薄弱待复习的概念数量（用于左侧导航角标展示）。
 * @param nodes 知识图谱概念节点列表
 * @param nowMs 当前参考时间戳（毫秒），默认取 Date.now()
 * @returns
 */
export function countDueReviewConcepts(nodes: ConceptNode[], nowMs = Date.now()): number {
  let count = 0;
  for (const node of nodes) {
    if (node.mastery === 'red') {
      count += 1;
      continue;
    }
    if (node.mastery !== 'green' && node.nextReviewAt) {
      const dueTs = Date.parse(node.nextReviewAt);
      if (!Number.isNaN(dueTs) && dueTs <= nowMs) {
        count += 1;
      }
    }
  }
  return count;
}

/**
 * 通知工作台其它区域（如左侧全局导航栏角标）知识图谱数据已更新。
 * @param nodes 最新概念节点列表
 */
function notifyMemoryGraphChanged(nodes: ConceptNode[]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ConceptNode[]>(MEMORY_GRAPH_CHANGED_EVENT, { detail: nodes }),
  );
}

/**
 * 订阅知识图谱变更事件，供左侧导航角标实时同步到期复习数量。
 * @param listener 收到最新概念列表时的回调
 * @returns
 */
export function subscribeMemoryGraphChanged(listener: (nodes: ConceptNode[]) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<ConceptNode[]>;
    if (Array.isArray(custom.detail)) {
      listener(custom.detail);
    }
  };
  window.addEventListener(MEMORY_GRAPH_CHANGED_EVENT, handler);
  return () => window.removeEventListener(MEMORY_GRAPH_CHANGED_EVENT, handler);
}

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

/** `updateConceptNode` 所需的节点、图谱与状态设置参数 */
interface UpdateConceptNodeParams {
  /** 要更新的概念节点主键 */
  id: string;
  /** 手动覆盖的掌握度与备注输入 */
  input: UpdateConceptNodeInput;
  /** 当前完整记忆图谱 */
  graph: MemoryGraphResponse;
  /** 当前图谱来源 */
  sourceMode: MemoryGraphSource;
  /** 更新图谱状态 */
  setGraph: Dispatch<SetStateAction<MemoryGraphResponse>>;
  /** 写入最近一次错误提示 */
  setError: Dispatch<SetStateAction<string | null>>;
  /** 更新保存中状态 */
  setSaving: Dispatch<SetStateAction<boolean>>;
}

/**
 * 按当前数据来源保存概念节点修正；离线模式写入 localStorage 并通知其它区域。
 * @param params 保存所需的节点、输入、图谱、来源与状态设置函数
 * @returns 是否保存成功
 */
async function updateConceptNode(params: UpdateConceptNodeParams): Promise<boolean> {
  const { id, input, graph, sourceMode, setGraph, setError, setSaving } = params;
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
      const nextNodes = graph.nodes.map((n) => (n.id === id ? updated : n));
      setGraph({ ...graph, nodes: nextNodes });
      notifyMemoryGraphChanged(nextNodes);
      return true;
    }

    // Offline no-Key demo fallback: update local state and persist in localStorage
    const nextNodes = graph.nodes.map((node) => {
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
    const nextGraph = { ...graph, nodes: nextNodes };
    setGraph(nextGraph);
    writeLocalDemoGraph(nextGraph);
    notifyMemoryGraphChanged(nextNodes);
    return true;
  } catch (err) {
    setError(err instanceof Error ? err.message : '保存概念修改失败');
    return false;
  } finally {
    setSaving(false);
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
      notifyMemoryGraphChanged(remote.nodes);
    } else {
      const local = readLocalDemoGraph();
      setGraph(local);
      setSourceMode('demo-local');
      notifyMemoryGraphChanged(local.nodes);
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
    (id: string, input: UpdateConceptNodeInput): Promise<boolean> =>
      updateConceptNode({ id, input, graph, sourceMode, setGraph, setError, setSaving }),
    [graph, sourceMode],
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
