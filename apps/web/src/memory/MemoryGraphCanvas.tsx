import type {
  ConceptNode,
  DemoId,
  MasteryStatus,
  UpdateConceptNodeInput,
} from '@warm-tutor/shared';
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
import {
  BookOpen,
  CheckCircle2,
  Clock,
  FlaskConical,
  MessageSquarePlus,
  RefreshCw,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useIsClient } from '../state/use-is-client';
import { useResolvedTheme } from '../state/theme-store';
import { useSessionViewState, useWorkbenchActions } from '../state/workbench-provider';
import { computeDagLayout } from './demo-seed';
import { useMemoryGraph } from './useMemoryGraph';

interface ConceptFlowNodeData extends Record<string, unknown> {
  concept: ConceptNode;
  selected: boolean;
}

type ConceptFlowNodeType = Node<ConceptFlowNodeData, 'concept'>;

const MASTERY_STYLE: Record<
  MasteryStatus,
  { label: string; dot: string; text: string; activeBorder: string; activeBg: string }
> = {
  red: {
    label: '薄弱 · 待复习',
    dot: 'bg-(--ct-red)',
    text: 'text-(--ct-red)',
    activeBorder: 'border-(--ct-red)/45',
    activeBg: 'bg-(--ct-red-soft)',
  },
  amber: {
    label: '学习中',
    dot: 'bg-(--ct-amber)',
    text: 'text-(--ct-amber)',
    activeBorder: 'border-(--ct-amber)/45',
    activeBg: 'bg-(--ct-amber-soft)',
  },
  green: {
    label: '已掌握',
    dot: 'bg-(--ct-green)',
    text: 'text-(--ct-green)',
    activeBorder: 'border-(--ct-green)/45',
    activeBg: 'bg-(--ct-green-soft)',
  },
};

const EVIDENCE_VERDICT_STYLE = {
  mastered: { label: '掌握', text: 'text-(--ct-green)', dot: 'bg-(--ct-green)' },
  weak: { label: '薄弱', text: 'text-(--ct-red)', dot: 'bg-(--ct-red)' },
  learning: { label: '学习中', text: 'text-(--ct-amber)', dot: 'bg-(--ct-amber)' },
} as const;

function ConceptNodeCard({ data }: NodeProps<ConceptFlowNodeType>) {
  const { concept, selected } = data;
  const style = MASTERY_STYLE[concept.mastery];

  return (
    <div
      data-testid={`concept-node-${concept.slug}`}
      data-mastery={concept.mastery}
      className={`w-[224px] rounded-xl border bg-(--ct-surface) p-3 text-left transition-colors ${
        selected
          ? 'border-(--ct-accent) ring-1 ring-(--ct-accent)'
          : 'border-(--ct-border-strong) hover:border-(--ct-text-3)'
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-none !bg-(--ct-border-strong)"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs text-(--ct-text-3)">{concept.category}</span>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${style.text}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
          {style.label}
        </span>
      </div>
      <div className="mt-1.5 truncate text-sm font-medium text-(--ct-text)">{concept.title}</div>
      <div className="mt-2 flex items-center justify-between border-t border-(--ct-border) pt-2 font-mono text-xs tabular-nums text-(--ct-text-2)">
        <span>R {concept.retrievability}%</span>
        <span>S {concept.fsrsStability.toFixed(1)}d</span>
        <span>{concept.evidences.length} 证据</span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-none !bg-(--ct-accent-ink)"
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
  onReviewLesson,
  onStartReviewSession,
}: {
  node: ConceptNode;
  saving: boolean;
  onClose: () => void;
  onSave: (input: UpdateConceptNodeInput) => Promise<boolean>;
  onReviewLesson: (node: ConceptNode) => void;
  onStartReviewSession: (node: ConceptNode) => void;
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
      className="flex h-full w-80 shrink-0 flex-col border-l border-(--ct-border) bg-(--ct-surface)"
    >
      <div className="flex items-start justify-between gap-2 border-b border-(--ct-border) p-4">
        <div className="min-w-0">
          <div className="text-xs text-(--ct-text-3)">{node.category}</div>
          <h2 className="mt-0.5 truncate text-sm font-medium text-(--ct-text)">{node.title}</h2>
        </div>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label="关闭概念详情抽屉"
          onPress={onClose}
          className="h-8 w-8 shrink-0 rounded-lg"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </Button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-(--ct-border) bg-(--ct-surface-2) p-3">
            <div className="text-xs text-(--ct-text-3)">可提取性</div>
            <div
              data-testid="concept-stat-retrievability"
              className="mt-1 font-mono text-xl leading-none font-medium tabular-nums text-(--ct-text)"
            >
              {node.retrievability}%
            </div>
          </div>
          <div className="rounded-lg border border-(--ct-border) bg-(--ct-surface-2) p-3">
            <div className="text-xs text-(--ct-text-3)">稳定性</div>
            <div className="mt-1 font-mono text-xl leading-none font-medium tabular-nums text-(--ct-text)">
              {node.fsrsStability.toFixed(1)}d
            </div>
          </div>
          <div className="rounded-lg border border-(--ct-border) bg-(--ct-surface-2) p-3">
            <div className="text-xs text-(--ct-text-3)">难度/次</div>
            <div className="mt-1 font-mono text-xl leading-none font-medium tabular-nums text-(--ct-text)">
              {node.fsrsDifficulty.toFixed(1)}/{node.fsrsReps}
            </div>
          </div>
        </div>

        <div>
          <div className="mb-2 text-xs font-medium text-(--ct-text-2)">手动修正掌握状态</div>
          <div className="grid grid-cols-3 gap-2">
            {(['red', 'amber', 'green'] as const).map((status) => {
              const meta = MASTERY_STYLE[status];
              const active = mastery === status;
              return (
                <Button
                  key={status}
                  size="sm"
                  variant="outline"
                  data-testid={`override-mastery-${status}`}
                  onPress={() => {
                    setMastery(status);
                    setSavedBanner(false);
                  }}
                  className={`h-8 gap-1.5 rounded-lg text-xs font-medium ${
                    active ? `${meta.activeBorder} ${meta.activeBg} ${meta.text}` : ''
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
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
            className="mb-2 block text-xs font-medium text-(--ct-text-2)"
          >
            学习备注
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
            placeholder="记录直觉总结或易错点"
            className="w-full rounded-lg border border-(--ct-border) bg-(--ct-surface-2) p-3 text-xs leading-relaxed text-(--ct-text) placeholder:text-(--ct-text-3) transition-colors focus:border-(--ct-accent) focus:outline-none"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="primary"
              isDisabled={saving}
              data-testid="save-concept-override"
              onPress={() => void handleSave()}
              className="h-8 gap-2 rounded-lg px-3 text-xs font-medium"
            >
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{saving ? '保存中' : '保存修正'}</span>
            </Button>
            {savedBanner ? (
              <span
                data-testid="concept-saved-badge"
                className="text-xs font-medium text-(--ct-green)"
              >
                已保存生效
              </span>
            ) : null}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-medium text-(--ct-text-2)">
              <BookOpen className="h-4 w-4 text-(--ct-text-3)" strokeWidth={1.5} />
              <span>错因与掌握证据链（{node.evidences.length}）</span>
            </span>
          </div>
          <div data-testid="concept-evidence-list" className="space-y-2">
            {node.evidences.map((ev) => {
              const verdictStyle =
                EVIDENCE_VERDICT_STYLE[ev.verdict as keyof typeof EVIDENCE_VERDICT_STYLE] ??
                EVIDENCE_VERDICT_STYLE.learning;
              return (
                <div
                  key={ev.id}
                  className="rounded-lg border border-(--ct-border) bg-(--ct-surface-2) p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-(--ct-text-2)">{ev.source}</span>
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${verdictStyle.text}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${verdictStyle.dot}`} />
                      {verdictStyle.label}
                    </span>
                  </div>
                  <p className="mt-2 leading-relaxed text-(--ct-text)">{ev.summary}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="space-y-2 border-t border-(--ct-border) p-4">
        <Button
          size="sm"
          variant="outline"
          fullWidth
          data-testid="concept-review-lesson-btn"
          onPress={() => onReviewLesson(node)}
          className="h-8 gap-2 rounded-lg text-xs font-medium"
        >
          <FlaskConical className="h-3.5 w-3.5 text-(--ct-text-2)" strokeWidth={1.5} />
          <span>{node.sourceSessionId ? '前往关联活教材章节复习' : '前往对应活教材章节复习'}</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          fullWidth
          data-testid="concept-start-review-session-btn"
          onPress={() => onStartReviewSession(node)}
          className="h-8 gap-2 rounded-lg text-xs font-medium text-(--ct-accent-ink) hover:bg-(--ct-accent-soft)"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>开启针对性复习会话</span>
        </Button>
      </div>
    </aside>
  );
}

/**
 * 尝试将内置免 Key 演示概念节点匹配到对应的示范活教材与锚定章节。
 * @param slug 概念节点短标识
 * @returns 命中内置示范时返回 `{ demoId, sectionId }`，否则返回 `null`
 */
function resolveBuiltinDemoTarget(slug: string): { demoId: DemoId; sectionId: string } | null {
  if (slug.includes('raft')) {
    return { demoId: 'raft', sectionId: 'quorum' };
  }
  if (slug.includes('microtask') || slug.includes('event')) {
    return { demoId: 'event-loop', sectionId: 'microtask-checkpoint' };
  }
  if (slug.includes('compound') || slug.includes('rule-72')) {
    return { demoId: 'compound-interest', sectionId: 'rule-72' };
  }
  if (slug.includes('damped') || slug.includes('oscillation')) {
    return { demoId: 'harmonic-motion', sectionId: 'damping-regimes' };
  }
  if (
    slug.includes('dijkstra') ||
    slug.includes('astar') ||
    slug.includes('a-star') ||
    slug.includes('priority-queue') ||
    slug.includes('graph')
  ) {
    return { demoId: 'dijkstra', sectionId: 'relaxation' };
  }
  return null;
}

export function MemoryGraphCanvas() {
  const isClient = useIsClient();
  const theme = useResolvedTheme();
  const selectDemoSession = useSessionViewState((state) => state.selectDemoSession);
  const requestScrollToSection = useSessionViewState((state) => state.requestScrollToSection);
  const setStageMode = useSessionViewState((state) => state.setStageMode);
  const { selectSession, startTargetedReviewSession } = useWorkbenchActions();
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

  const flowEdges = useMemo<Edge[]>(() => {
    const mutedStroke = theme === 'dark' ? 'rgba(237, 237, 239, 0.24)' : 'rgba(23, 23, 23, 0.22)';
    const activeStroke = theme === 'dark' ? '#7da1ff' : '#2b59c3';

    return graph.edges.map((edge) => {
      const isConnected =
        selectedNode !== null &&
        (edge.prerequisiteId === selectedNode.id || edge.dependentId === selectedNode.id);
      const stroke = isConnected ? activeStroke : mutedStroke;
      return {
        id: edge.id,
        source: edge.prerequisiteId,
        target: edge.dependentId,
        animated: false,
        style: { stroke, strokeWidth: isConnected ? 2 : 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 16, height: 16 },
      };
    });
  }, [graph.edges, selectedNode, theme]);

  const handleStartReviewSession = async (node: ConceptNode) => {
    const started = await startTargetedReviewSession({
      title: node.title,
      category: node.category,
      notes: node.notes || undefined,
      evidenceSummary: node.evidences[0]?.summary,
    });
    if (started) {
      void navigate({ to: '/app' });
    }
  };

  const handleReviewLesson = async (node: ConceptNode) => {
    const linkedSessionId =
      node.sourceSessionId ?? node.evidences.find((ev) => ev.sessionId)?.sessionId ?? null;
    const linkedSectionId =
      node.sourceSectionId ?? node.evidences.find((ev) => ev.sectionId)?.sectionId ?? null;

    if (linkedSessionId) {
      await selectSession(linkedSessionId);
      setStageMode('reading');
      if (linkedSectionId) {
        requestScrollToSection(linkedSectionId);
      }
      void navigate({ to: '/app' });
      return;
    }

    const demoTarget = resolveBuiltinDemoTarget(node.slug);
    if (demoTarget) {
      selectDemoSession(demoTarget.demoId);
      requestScrollToSection(linkedSectionId ?? demoTarget.sectionId);
      void navigate({ to: '/app' });
      return;
    }

    await handleStartReviewSession(node);
  };

  if (!isClient) {
    return (
      <div
        data-testid="memory-ssr-placeholder"
        className="flex h-full items-center justify-center bg-(--ct-canvas-bg) text-xs text-(--ct-text-3)"
      >
        正在初始化 FSRS 知识掌握度图谱
      </div>
    );
  }

  return (
    <div
      data-testid="memory-graph-root"
      className="flex h-full min-h-0 flex-col overflow-hidden bg-(--ct-canvas-bg)"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--ct-border) bg-(--ct-surface) px-4 py-2">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="inline-flex items-center gap-2">
            <span className="font-medium text-(--ct-text)">FSRS 知识掌握度图谱</span>
            <span
              data-testid="memory-beta-badge"
              title="Beta 功能：仍在迭代完善中"
              className="inline-flex items-center rounded-full border border-(--ct-border) bg-(--ct-surface-2) px-1.5 text-[10px] leading-4 font-medium text-(--ct-text-3)"
            >
              Beta
            </span>
          </span>
          <div className="flex items-center gap-3 font-mono tabular-nums text-(--ct-text-2)">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-(--ct-red)" />
              薄弱 {counts.red}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-(--ct-amber)" />
              学习中 {counts.amber}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-(--ct-green)" />
              已掌握 {counts.green}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-(--ct-text-3)">
          <span
            data-testid="memory-source-badge"
            className="inline-flex items-center gap-1.5 font-mono"
          >
            <Clock className="h-3.5 w-3.5 text-(--ct-text-3)" strokeWidth={1.5} />
            {sourceMode === 'backend' ? 'PostgreSQL 实时同步' : '免 Key 预置图谱'}
          </span>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="刷新记忆图谱"
            onPress={() => void reload()}
            className="h-7 w-7 rounded-lg"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              strokeWidth={1.5}
            />
          </Button>
        </div>
      </div>

      {error ? (
        <div className="border-b border-(--ct-red)/30 bg-(--ct-red-soft) px-4 py-2 text-xs text-(--ct-red)">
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
            <Background
              gap={20}
              size={1}
              color={theme === 'dark' ? 'rgba(237, 237, 239, 0.08)' : 'rgba(23, 23, 23, 0.09)'}
            />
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
            onReviewLesson={(node) => void handleReviewLesson(node)}
            onStartReviewSession={(node) => void handleStartReviewSession(node)}
          />
        ) : null}
      </div>
    </div>
  );
}
