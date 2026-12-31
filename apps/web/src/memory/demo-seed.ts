import type { ConceptEdge, ConceptNode, MemoryGraphResponse } from '@code-tutor/shared';

/** 免 Key 离线演示模式下的预置 CS 知识掌握度图谱种子数据 */
export const PREBUILT_DEMO_MEMORY_GRAPH: MemoryGraphResponse = {
  nodes: [
    {
      id: 'demo-min-heap',
      slug: 'min-heap',
      title: '优先队列 (MinHeap)',
      category: '数据结构',
      mastery: 'green',
      notes: '二叉堆 siftUp / siftDown 维护 O(log V) 弹出最小值。',
      fsrsStability: 18.4,
      fsrsDifficulty: 3.6,
      fsrsState: 2,
      fsrsReps: 5,
      fsrsLapses: 0,
      retrievability: 92,
      lastReviewAt: '2026-12-29T00:00:00.000Z',
      nextReviewAt: '2027-01-12T00:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-1',
          conceptId: 'demo-min-heap',
          source: '免 Key 预置基线 · 对话回合 #4',
          verdict: 'mastered',
          summary: '准确推导了 siftUp 的 O(log V) 复杂度并能手写堆调整逻辑。',
          payload: { demo: 'dijkstra' },
          createdAt: '2026-12-29T00:00:00.000Z',
        },
      ],
    },
    {
      id: 'demo-bfs',
      slug: 'bfs-traversal',
      title: 'BFS 无权图遍历',
      category: '图论基础',
      mastery: 'green',
      notes: 'FIFO 队列保证首次入队即无权图最短跳数。',
      fsrsStability: 14.0,
      fsrsDifficulty: 3.9,
      fsrsState: 2,
      fsrsReps: 4,
      fsrsLapses: 0,
      retrievability: 89,
      lastReviewAt: '2026-12-28T00:00:00.000Z',
      nextReviewAt: '2027-01-09T00:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-2',
          conceptId: 'demo-bfs',
          source: '免 Key 预置基线',
          verdict: 'mastered',
          summary: '能清晰区分队列与栈对图遍历层序的影响。',
          payload: { demo: 'dijkstra' },
          createdAt: '2026-12-28T00:00:00.000Z',
        },
      ],
    },
    {
      id: 'demo-relaxation',
      slug: 'edge-relaxation',
      title: '边松弛 (Relaxation)',
      category: '图论算法',
      mastery: 'red',
      notes: '注意：首次入队不代表最终最短路，需要持续比较 g(u)+w < g(v)。',
      fsrsStability: 1.6,
      fsrsDifficulty: 6.8,
      fsrsState: 3,
      fsrsReps: 2,
      fsrsLapses: 2,
      retrievability: 42,
      lastReviewAt: '2026-12-28T00:00:00.000Z',
      nextReviewAt: '2026-12-30T00:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-3',
          conceptId: 'demo-relaxation',
          source: 'Dijkstra 实验 · 里程碑',
          verdict: 'weak',
          summary: '误以为节点第一次入队时 gScore 就是最终最短距离，忽略了重复松弛更新。',
          payload: { demo: 'dijkstra', sectionId: 'relaxation', kind: 'stuck' },
          sectionId: 'relaxation',
          createdAt: '2026-12-30T00:00:00.000Z',
        },
        {
          id: 'ev-demo-4',
          conceptId: 'demo-relaxation',
          source: 'Dijkstra 实验 · 对话复盘',
          verdict: 'learning',
          summary: '对边松弛在负权边场景下贪心失效的原因解释尚不完整。',
          payload: { demo: 'dijkstra', topic: 'negative-weight-edges' },
          createdAt: '2026-12-29T12:00:00.000Z',
        },
      ],
    },
    {
      id: 'demo-dijkstra',
      slug: 'dijkstra-shortest-path',
      title: 'Dijkstra 最短路',
      category: '图论算法',
      mastery: 'amber',
      notes: '依赖非负边权，出队时距离锁定。',
      fsrsStability: 4.2,
      fsrsDifficulty: 5.5,
      fsrsState: 2,
      fsrsReps: 2,
      fsrsLapses: 1,
      retrievability: 64,
      lastReviewAt: '2026-12-29T00:00:00.000Z',
      nextReviewAt: '2027-01-02T00:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-5',
          conceptId: 'demo-dijkstra',
          source: 'Dijkstra 交互式课件',
          verdict: 'learning',
          summary: '已完成绕障寻路实验，但需结合边松弛证明贪心选择性质。',
          payload: { demo: 'dijkstra' },
          createdAt: '2026-12-29T15:00:00.000Z',
        },
      ],
    },
    {
      id: 'demo-astar',
      slug: 'astar-heuristic',
      title: 'A* 启发式搜索',
      category: '图论算法',
      mastery: 'amber',
      notes: 'f(n)=g(n)+h(n)，要求启发函数可采纳（admissible）。',
      fsrsStability: 2.1,
      fsrsDifficulty: 6.2,
      fsrsState: 1,
      fsrsReps: 1,
      fsrsLapses: 0,
      retrievability: 51,
      lastReviewAt: '2026-12-30T00:00:00.000Z',
      nextReviewAt: '2027-01-01T00:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-6',
          conceptId: 'demo-astar',
          source: 'FSRS 前置溯源',
          verdict: 'learning',
          summary: '理解曼哈顿距离方向性，但高阶概念波动溯源至前置薄弱点「边松弛」。',
          payload: { rootCause: 'edge-relaxation' },
          createdAt: '2026-12-30T08:00:00.000Z',
        },
      ],
    },
    {
      id: 'demo-raft-quorum',
      slug: 'raft-quorum',
      title: 'Raft 多数派与任期 (Quorum)',
      category: '分布式系统',
      mastery: 'red',
      notes: '任意两个多数派必有交集节点，防止脑裂双主提交。',
      fsrsStability: 1.9,
      fsrsDifficulty: 7.1,
      fsrsState: 3,
      fsrsReps: 1,
      fsrsLapses: 1,
      retrievability: 46,
      lastReviewAt: '2026-12-29T00:00:00.000Z',
      nextReviewAt: '2026-12-31T00:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-7',
          conceptId: 'demo-raft-quorum',
          source: 'Raft 脑裂模拟 · 里程碑',
          verdict: 'weak',
          summary: '对网络分区后旧 Leader 无法提交日志的多数派交集证明仍有犹豫。',
          payload: { demo: 'raft', sectionId: 'quorum' },
          sectionId: 'quorum',
          createdAt: '2026-12-30T10:00:00.000Z',
        },
      ],
    },
    {
      id: 'demo-microtask',
      slug: 'js-microtask-checkpoint',
      title: 'JS 微任务检查点 (Microtask)',
      category: '运行时底层',
      mastery: 'green',
      notes: '调用栈清空后必须彻底排空 Microtask Queue 才进入下个 Macrotask。',
      fsrsStability: 12.5,
      fsrsDifficulty: 4.1,
      fsrsState: 2,
      fsrsReps: 3,
      fsrsLapses: 0,
      retrievability: 94,
      lastReviewAt: '2026-12-30T00:00:00.000Z',
      nextReviewAt: '2027-01-10T00:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-8',
          conceptId: 'demo-microtask',
          source: 'JS Event Loop 调度台',
          verdict: 'mastered',
          summary: '准确预测了 Promise.then 嵌套 queueMicrotask 与 async/await 的执行顺序。',
          payload: { demo: 'event-loop', sectionId: 'microtask-checkpoint' },
          sectionId: 'microtask-checkpoint',
          createdAt: '2026-12-30T11:00:00.000Z',
        },
      ],
    },
    {
      id: 'demo-compound-rule72',
      slug: 'compound-interest-rule-72',
      title: '复利折现与 72 法则',
      category: '金融与经济学',
      mastery: 'red',
      notes: '注意扣除通胀后使用费雪方程式计算实际购买力增长。',
      fsrsStability: 1.4,
      fsrsDifficulty: 6.4,
      fsrsState: 3,
      fsrsReps: 1,
      fsrsLapses: 1,
      retrievability: 45,
      lastReviewAt: '2026-12-29T00:00:00.000Z',
      nextReviewAt: '2026-12-30T12:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-9',
          conceptId: 'demo-compound-rule72',
          source: '复利活教材 · 里程碑',
          verdict: 'weak',
          summary: '混淆了名义利率与扣除通胀后的实际复合年化收益率。',
          payload: { demo: 'compound-interest', sectionId: 'rule-72' },
          sectionId: 'rule-72',
          createdAt: '2026-12-30T12:00:00.000Z',
        },
      ],
    },
    {
      id: 'demo-damped-oscillation',
      slug: 'damped-oscillation',
      title: '阻尼比与临界阻尼',
      category: '自然科学与物理',
      mastery: 'amber',
      notes: 'ζ = 1 临界阻尼恰能最快无过冲回到平衡位置。',
      fsrsStability: 3.8,
      fsrsDifficulty: 5.2,
      fsrsState: 2,
      fsrsReps: 2,
      fsrsLapses: 0,
      retrievability: 68,
      lastReviewAt: '2026-12-29T00:00:00.000Z',
      nextReviewAt: '2027-01-03T00:00:00.000Z',
      isDemoSeed: true,
      evidences: [
        {
          id: 'ev-demo-10',
          conceptId: 'demo-damped-oscillation',
          source: '阻尼振动实验',
          verdict: 'learning',
          summary: '已观察欠阻尼包络线衰减，需进一步对比过阻尼与临界阻尼响应速度。',
          payload: { demo: 'harmonic-motion', sectionId: 'damping-regimes' },
          sectionId: 'damping-regimes',
          createdAt: '2026-12-30T13:00:00.000Z',
        },
      ],
    },
  ],
  edges: [
    { id: 'e-1', prerequisiteId: 'demo-min-heap', dependentId: 'demo-relaxation' },
    { id: 'e-2', prerequisiteId: 'demo-bfs', dependentId: 'demo-relaxation' },
    { id: 'e-3', prerequisiteId: 'demo-relaxation', dependentId: 'demo-dijkstra' },
    { id: 'e-4', prerequisiteId: 'demo-relaxation', dependentId: 'demo-astar' },
    { id: 'e-5', prerequisiteId: 'demo-dijkstra', dependentId: 'demo-astar' },
  ],
};

/**
 * 基于最长前置路径深度对有向无环图节点执行从左到右的分层坐标布局。
 */
export function computeDagLayout(
  nodes: ConceptNode[],
  edges: ConceptEdge[],
): Map<string, { x: number; y: number }> {
  const prereqsByNode = new Map<string, string[]>();
  for (const node of nodes) {
    prereqsByNode.set(node.id, []);
  }
  for (const edge of edges) {
    const list = prereqsByNode.get(edge.dependentId);
    if (list) list.push(edge.prerequisiteId);
  }

  const depthCache = new Map<string, number>();
  const visiting = new Set<string>();

  const getDepth = (id: string): number => {
    const cached = depthCache.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const prereqs = prereqsByNode.get(id) ?? [];
    const depth = prereqs.length === 0 ? 0 : 1 + Math.max(...prereqs.map((pid) => getDepth(pid)));
    visiting.delete(id);
    depthCache.set(id, depth);
    return depth;
  };

  const columns = new Map<number, ConceptNode[]>();
  for (const node of nodes) {
    const col = getDepth(node.id);
    const bucket = columns.get(col) ?? [];
    bucket.push(node);
    columns.set(col, bucket);
  }

  const positions = new Map<string, { x: number; y: number }>();
  for (const [col, bucket] of columns.entries()) {
    bucket.forEach((node, rowIdx) => {
      positions.set(node.id, {
        x: 36 + col * 265,
        y: 36 + rowIdx * 124,
      });
    });
  }
  return positions;
}
