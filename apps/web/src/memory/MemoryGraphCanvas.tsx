import type {
  ConceptNode,
  DemoId,
  MasteryStatus,
  UpdateConceptNodeInput,
} from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { BookOpen, CheckCircle2, Clock, FlaskConical, RefreshCw, X } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { useWorkbench } from '../state/workbench-context';
import { computeDagLayout } from './demo-seed';
import { useMemoryGraph } from './useMemoryGraph';

interface ConceptFlowNodeData extends Record<string, unknown> {
  concept: ConceptNode;
  selected: boolean;
}

type ConceptFlowNodeType = Node<ConceptFlowNodeData, 'concept'>;

const MASTERY_STYLE: Record<
  MasteryStatus,
  { label: string; border: string; bg: string; dot: string; badgeText: string }
> = {
  red: {
    label: '薄弱 · 待复习',
    border: 'border-[var(--ct-red)]/60',
    bg: 'bg-[var(--ct-red-soft)]',
    dot: 'bg-[var(--ct-red)]',
    badgeText: 'text-[var(--ct-red)]',
  },
  amber: {
    label: '学习中',
    border: 'border-[var(--ct-amber)]/60',
    bg: 'bg-[var(--ct-amber-soft)]',
    dot: 'bg-[var(--ct-amber)]',
    badgeText: 'text-[var(--ct-amber)]',
  },
  green: {
    label: '已掌握',
    border: 'border-[var(--ct-green)]/60',
    bg: 'bg-[var(--ct-green-soft)]',
    dot: 'bg-[var(--ct-green)]',
    badgeText: 'text-[var(--ct-green)]',
  },
};

const noopSubscribe = () => () => {};

/**
 * 判断当前是否处于客户端运行环境，避免 React Flow 在 SSR 阶段挂载引发 Hydration 报错。
 */
function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

function ConceptNodeCard({ data }: NodeProps<ConceptFlowNodeType>) {
  const { concept, selected } = data;
  const style = MASTERY_STYLE[concept.mastery];

  return (
    <div
      data-testid={`concept-node-${concept.slug}`}
      data-mastery={concept.mastery}
      className={`w-[216px] rounded-xl border px-3 py-2.5 text-left shadow-sm transition-shadow ${style.border} ${style.bg} ${
        selected ? 'ring-2 ring-[var(--ct-accent)]' : ''
      }`}
      style={{ backgroundColor: 'var(--ct-surface)' }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-none !bg-[var(--ct-border-strong)]"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[10.5px] font-medium text-[var(--ct-text-3)]">
          {concept.category}
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${style.bg} ${style.badgeText}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
          {style.label}
        </span>
      </div>
      <div className="mt-1 truncate text-xs font-semibold text-[var(--ct-text)]">
        {concept.title}
      </div>
      <div className="mt-1.5 flex items-center justify-between font-mono text-[10.5px] text-[var(--ct-text-2)]">
        <span>R: {concept.retrievability}%</span>
        <span>S: {concept.fsrsStability.toFixed(1)}d</span>
        <span>{concept.evidences.length} 条证据</span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-none !bg-[var(--ct-accent)]"
      />
    </div>
  );
}

const NODE_TYPES = { concept: ConceptNodeCard };

function ConceptDetailDrawer({
  node,
  saving,
  onClose,
  onSave,
  onLaunchDemo,
}: {
  node: ConceptNode;
  saving: boolean;
  onClose: () => void;
  onSave: (input: UpdateConceptNodeInput) => Promise<boolean>;
  onLaunchDemo: (slug: string) => void;
}) {
  const [mastery, setMastery] = useState<MasteryStatus>(node.mastery);
  const [notes, setNotes] = useState<string>(node.notes);
  const [savedBanner, setSavedBanner] = useState<boolean>(false);

  const handleSave = async () => {
    const patch: UpdateConceptNodeInput = { notes };
    if (mastery !== node.mastery) {
      patch.mastery = mastery;
    }
    const ok = await onSave(patch);
    if (ok) {
      setSavedBanner(true);
    }
  };

  return (
    <aside
      data-testid="concept-detail-drawer"
      aria-label="概念掌握度详情与证据链"
      className="flex h-full w-80 shrink-0 flex-col border-l border-[var(--ct-border)] bg-[var(--ct-surface)]"
    >
      <div className="flex items-start justify-between gap-2 border-b border-[var(--ct-border)] p-3.5">
        <div className="min-w-0">
          <div className="text-[11px] text-[var(--ct-text-3)]">{node.category}</div>
          <h2 className="truncate text-sm font-semibold text-[var(--ct-text)]">{node.title}</h2>
        </div>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label="关闭概念详情抽屉"
          onPress={onClose}
          className="h-7 w-7 shrink-0"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-3.5">
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-2">
            <div className="text-[10.5px] text-[var(--ct-text-3)]">可提取性</div>
            <div className="font-mono text-xs font-semibold text-[var(--ct-text)]">
              {node.retrievability}%
            </div>
          </div>
          <div className="rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-2">
            <div className="text-[10.5px] text-[var(--ct-text-3)]">FSRS 稳定性</div>
            <div className="font-mono text-xs font-semibold text-[var(--ct-text)]">
              {node.fsrsStability.toFixed(1)}d
            </div>
          </div>
          <div className="rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-2">
            <div className="text-[10.5px] text-[var(--ct-text-3)]">难度 / 复习</div>
            <div className="font-mono text-xs font-semibold text-[var(--ct-text)]">
              {node.fsrsDifficulty.toFixed(1)} / {node.fsrsReps}
            </div>
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-xs font-semibold text-[var(--ct-text)]">手动修正掌握状态</div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['red', 'amber', 'green'] as const).map((status) => {
              const meta = MASTERY_STYLE[status];
              const active = mastery === status;
              return (
                <Button
                  key={status}
                  size="sm"
                  variant={active ? 'secondary' : 'outline'}
                  data-testid={`override-mastery-${status}`}
                  onPress={() => {
                    setMastery(status);
                    setSavedBanner(false);
                  }}
                  className={`h-8 text-[11px] font-medium ${
                    active ? `${meta.border} ${meta.bg} ${meta.badgeText}` : ''
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                  <span>
                    {status === 'red' ? '薄弱' : status === 'amber' ? '学习中' : '已掌握'}
                  </span>
                </Button>
              );
            })}
          </div>
        </div>

        <div>
          <label
            htmlFor="concept-notes-input"
            className="mb-1.5 block text-xs font-semibold text-[var(--ct-text)]"
          >
            学习备注（可编辑）
          </label>
          <textarea
            id="concept-notes-input"
            data-testid="concept-notes-input"
            rows={3}
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              setSavedBanner(false);
            }}
            placeholder="写下你的直觉总结或易错点..."
            className="w-full rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-2.5 text-xs text-[var(--ct-text)] focus:border-[var(--ct-accent)] focus:outline-none"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="primary"
              isDisabled={saving}
              data-testid="save-concept-override"
              onPress={() => void handleSave()}
              className="h-8 px-3 text-xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{saving ? '保存中...' : '保存修正'}</span>
            </Button>
            {savedBanner ? (
              <span
                data-testid="concept-saved-badge"
                className="text-[11px] font-medium text-[var(--ct-green)]"
              >
                已保存生效
              </span>
            ) : null}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ct-text)]">
              <BookOpen className="h-3.5 w-3.5 text-[var(--ct-accent)]" />
              错因与掌握证据链（{node.evidences.length}）
            </span>
          </div>
          <div data-testid="concept-evidence-list" className="space-y-2">
            {node.evidences.map((ev) => (
              <div
                key={ev.id}
                className="rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="font-medium text-[var(--ct-text-2)]">{ev.source}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-semibold ${
                      ev.verdict === 'mastered'
                        ? 'bg-[var(--ct-green-soft)] text-[var(--ct-green)]'
                        : ev.verdict === 'weak'
                          ? 'bg-[var(--ct-red-soft)] text-[var(--ct-red)]'
                          : 'bg-[var(--ct-amber-soft)] text-[var(--ct-amber)]'
                    }`}
                  >
                    {ev.verdict === 'mastered' ? '掌握' : ev.verdict === 'weak' ? '薄弱' : '学习中'}
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-[var(--ct-text)]">{ev.summary}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="border-t border-[var(--ct-border)] p-3">
        <Button
          size="sm"
          variant="outline"
          fullWidth
          onPress={() => onLaunchDemo(node.slug)}
          className="h-8 text-xs"
        >
          <FlaskConical className="h-3.5 w-3.5" />
          <span>前往对应交互实验巩固</span>
        </Button>
      </div>
    </aside>
  );
}

export function MemoryGraphCanvas() {
  const isClient = useIsClient();
  const { theme, setActiveDemo } = useWorkbench();
  const navigate = useNavigate();
  const {
    graph,
    loading,
    sourceMode,
    selectedNode,
    selectNode,
    saving,
    error,
    updateNode,
    reload,
  } = useMemoryGraph();

  const counts = useMemo(() => {
    let red = 0;
    let amber = 0;
    let green = 0;
    for (const node of graph.nodes) {
      if (node.mastery === 'red') red += 1;
      else if (node.mastery === 'amber') amber += 1;
      else green += 1;
    }
    return { red, amber, green };
  }, [graph.nodes]);

  const flowNodes = useMemo<ConceptFlowNodeType[]>(() => {
    const positions = computeDagLayout(graph.nodes, graph.edges);
    return graph.nodes.map((concept) => ({
      id: concept.id,
      type: 'concept',
      position: positions.get(concept.id) ?? { x: 40, y: 40 },
      data: {
        concept,
        selected: selectedNode?.id === concept.id,
      },
    }));
  }, [graph.nodes, graph.edges, selectedNode?.id]);

  const flowEdges = useMemo<Edge[]>(
    () =>
      graph.edges.map((edge) => ({
        id: edge.id,
        source: edge.prerequisiteId,
        target: edge.dependentId,
        animated: true,
        style: { stroke: 'var(--ct-accent)', strokeWidth: 1.8 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#3b82f6' },
      })),
    [graph.edges],
  );

  const handleLaunchDemo = (slug: string) => {
    let targetDemo: DemoId = 'dijkstra';
    if (slug.includes('raft')) targetDemo = 'raft';
    else if (slug.includes('microtask') || slug.includes('event')) targetDemo = 'event-loop';
    setActiveDemo(targetDemo);
    void navigate({ to: '/' });
  };

  if (!isClient) {
    return (
      <div
        data-testid="memory-ssr-placeholder"
        className="flex h-full items-center justify-center rounded-xl border border-[var(--ct-border)] bg-[var(--ct-canvas-bg)] text-xs text-[var(--ct-text-3)]"
      >
        正在初始化 FSRS 知识掌握度图谱...
      </div>
    );
  }

  return (
    <div
      data-testid="memory-graph-root"
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--ct-border)] bg-[var(--ct-canvas-bg)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ct-border)] bg-[var(--ct-surface)] px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-[var(--ct-text)]">FSRS 知识掌握度图谱 (DAG)</span>
          <span className="rounded-full bg-[var(--ct-red-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ct-red)]">
            薄弱 {counts.red}
          </span>
          <span className="rounded-full bg-[var(--ct-amber-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ct-amber)]">
            学习中 {counts.amber}
          </span>
          <span className="rounded-full bg-[var(--ct-green-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ct-green)]">
            已掌握 {counts.green}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[var(--ct-text-2)]">
          <span
            data-testid="memory-source-badge"
            className="inline-flex items-center gap-1 rounded-full border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2 py-0.5"
          >
            <Clock className="h-3 w-3 text-[var(--ct-teal)]" />
            {sourceMode === 'backend' ? 'PostgreSQL 实时同步' : '免 Key 预置图谱'}
          </span>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="刷新记忆图谱"
            onPress={() => void reload()}
            className="h-6 w-6"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {error ? (
        <div className="border-b border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] px-3.5 py-1.5 text-xs text-[var(--ct-red)]">
          {error}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            className={theme}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            onNodeClick={(_event, node) => {
              selectNode(node.id);
            }}
            onPaneClick={() => {
              selectNode(null);
            }}
          >
            <Background gap={18} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        {selectedNode ? (
          <ConceptDetailDrawer
            key={selectedNode.id}
            node={selectedNode}
            saving={saving}
            onClose={() => selectNode(null)}
            onSave={(patch) => updateNode(selectedNode.id, patch)}
            onLaunchDemo={handleLaunchDemo}
          />
        ) : null}
      </div>
    </div>
  );
}
