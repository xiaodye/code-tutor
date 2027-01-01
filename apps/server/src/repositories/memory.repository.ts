import {
  MASTERY_LABELS,
  type ConceptEdge,
  type ConceptNode,
  type CreateConceptNodeInput,
  type EvidenceVerdict,
  type LearningEvidence,
  type MasteryStatus,
  type MemoryGraphResponse,
  type UpdateConceptNodeInput,
} from '@warm-tutor/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DatabaseClient } from '../db/client.js';
import { conceptEdges, conceptNodes, learningEvidences } from '../db/schema.js';
import {
  applyManualMasteryToFsrs,
  computeRetrievabilityPercent,
  type FsrsCardSnapshot,
} from '../services/fsrs.service.js';

/** 当新增前置依赖边会导致知识图谱出现有向环路时抛出的领域异常 */
export class DagCycleError extends Error {
  /** 机器可读错误码 */
  readonly code = 'DAG_CYCLE_DETECTED';

  constructor(message = '新增依赖边会在概念知识图谱中形成环路（DAG 约束拒绝写入）。') {
    super(message);
    this.name = 'DagCycleError';
  }
}

/** 当目标概念节点不存在时抛出的领域异常 */
export class ConceptNotFoundError extends Error {
  /** 机器可读错误码 */
  readonly code = 'CONCEPT_NOT_FOUND';

  constructor(id: string) {
    super(`未找到概念节点：${id}`);
    this.name = 'ConceptNotFoundError';
  }
}

interface DemoSeedNodeSpec {
  slug: string;
  title: string;
  category: string;
  mastery: MasteryStatus;
  notes: string;
  stability: number;
  difficulty: number;
  state: number;
  reps: number;
  lapses: number;
  lastReviewDaysAgo: number;
  nextReviewDaysFromNow: number;
  evidences: Array<{
    source: string;
    verdict: EvidenceVerdict;
    summary: string;
    payload: Record<string, unknown>;
  }>;
}

const DEMO_SEED_NODES: DemoSeedNodeSpec[] = [
  {
    slug: 'min-heap',
    title: '优先队列 (MinHeap)',
    category: '数据结构',
    mastery: 'green',
    notes: '二叉堆 siftUp / siftDown 维护 O(log V) 弹出最小值。',
    stability: 18.4,
    difficulty: 3.6,
    state: 2,
    reps: 5,
    lapses: 0,
    lastReviewDaysAgo: 2,
    nextReviewDaysFromNow: 12,
    evidences: [
      {
        source: '免 Key 预置基线 · 对话回合 #4',
        verdict: 'mastered',
        summary: '准确推导了 siftUp 的 O(log V) 复杂度并能手写堆调整逻辑。',
        payload: { demo: 'dijkstra', verifiedBy: 'seed' },
      },
    ],
  },
  {
    slug: 'bfs-traversal',
    title: 'BFS 无权图遍历',
    category: '图论基础',
    mastery: 'green',
    notes: 'FIFO 队列保证首次入队即无权图最短跳数。',
    stability: 14.0,
    difficulty: 3.9,
    state: 2,
    reps: 4,
    lapses: 0,
    lastReviewDaysAgo: 3,
    nextReviewDaysFromNow: 9,
    evidences: [
      {
        source: '免 Key 预置基线',
        verdict: 'mastered',
        summary: '能清晰区分队列与栈对图遍历层序的影响。',
        payload: { demo: 'dijkstra', verifiedBy: 'seed' },
      },
    ],
  },
  {
    slug: 'edge-relaxation',
    title: '边松弛 (Relaxation)',
    category: '图论算法',
    mastery: 'red',
    notes: '注意：首次入队不代表最终最短路，需要持续比较 g(u)+w < g(v)。',
    stability: 1.6,
    difficulty: 6.8,
    state: 3,
    reps: 2,
    lapses: 2,
    lastReviewDaysAgo: 3,
    nextReviewDaysFromNow: -1,
    evidences: [
      {
        source: 'Dijkstra 实验 · 里程碑',
        verdict: 'weak',
        summary: '误以为节点第一次入队时 gScore 就是最终最短距离，忽略了重复松弛更新。',
        payload: { demo: 'dijkstra', kind: 'stuck', steps: 7 },
      },
      {
        source: 'Dijkstra 实验 · 对话复盘',
        verdict: 'learning',
        summary: '对边松弛在负权边场景下贪心失效的原因解释尚不完整。',
        payload: { demo: 'dijkstra', topic: 'negative-weight-edges' },
      },
    ],
  },
  {
    slug: 'dijkstra-shortest-path',
    title: 'Dijkstra 最短路',
    category: '图论算法',
    mastery: 'amber',
    notes: '依赖非负边权，出队时距离锁定。',
    stability: 4.2,
    difficulty: 5.5,
    state: 2,
    reps: 2,
    lapses: 1,
    lastReviewDaysAgo: 2,
    nextReviewDaysFromNow: 2,
    evidences: [
      {
        source: 'Dijkstra 交互式课件',
        verdict: 'learning',
        summary: '已完成绕障寻路实验，但需结合边松弛证明贪心选择性质。',
        payload: { demo: 'dijkstra', algorithm: 'dijkstra' },
      },
    ],
  },
  {
    slug: 'astar-heuristic',
    title: 'A* 启发式搜索',
    category: '图论算法',
    mastery: 'amber',
    notes: 'f(n)=g(n)+h(n)，要求启发函数可采纳（admissible）。',
    stability: 2.1,
    difficulty: 6.2,
    state: 1,
    reps: 1,
    lapses: 0,
    lastReviewDaysAgo: 1,
    nextReviewDaysFromNow: 1,
    evidences: [
      {
        source: 'FSRS 前置溯源',
        verdict: 'learning',
        summary: '理解曼哈顿距离方向性，但高阶概念波动溯源至前置薄弱点「边松弛」。',
        payload: { demo: 'dijkstra', rootCause: 'edge-relaxation' },
      },
    ],
  },
  {
    slug: 'raft-quorum',
    title: 'Raft 多数派与任期 (Quorum)',
    category: '分布式系统',
    mastery: 'red',
    notes: '任意两个多数派必有交集节点，防止脑裂双主提交。',
    stability: 1.9,
    difficulty: 7.1,
    state: 3,
    reps: 1,
    lapses: 1,
    lastReviewDaysAgo: 2,
    nextReviewDaysFromNow: 0,
    evidences: [
      {
        source: 'Raft 脑裂模拟 · 里程碑',
        verdict: 'weak',
        summary: '对网络分区后旧 Leader 无法提交日志的多数派交集证明仍有犹豫。',
        payload: { demo: 'raft', partitioned: true },
      },
    ],
  },
  {
    slug: 'js-microtask-checkpoint',
    title: 'JS 微任务检查点 (Microtask)',
    category: '运行时底层',
    mastery: 'green',
    notes: '调用栈清空后必须彻底排空 Microtask Queue 才进入下个 Macrotask。',
    stability: 12.5,
    difficulty: 4.1,
    state: 2,
    reps: 3,
    lapses: 0,
    lastReviewDaysAgo: 1,
    nextReviewDaysFromNow: 10,
    evidences: [
      {
        source: 'JS Event Loop 调度台',
        verdict: 'mastered',
        summary: '准确预测了 Promise.then 嵌套 queueMicrotask 与 async/await 的执行顺序。',
        payload: { demo: 'event-loop', sectionId: 'microtask-checkpoint' },
      },
    ],
  },
  {
    slug: 'compound-interest-rule-72',
    title: '复利折现与 72 法则',
    category: '金融与经济学',
    mastery: 'red',
    notes: '注意扣除通胀后使用费雪方程式计算实际购买力增长。',
    stability: 1.4,
    difficulty: 6.4,
    state: 3,
    reps: 1,
    lapses: 1,
    lastReviewDaysAgo: 2,
    nextReviewDaysFromNow: -1,
    evidences: [
      {
        source: '复利活教材 · 里程碑',
        verdict: 'weak',
        summary: '混淆了名义利率与扣除通胀后的实际复合年化收益率。',
        payload: { demo: 'compound-interest', sectionId: 'rule-72' },
      },
    ],
  },
  {
    slug: 'damped-oscillation',
    title: '阻尼比与临界阻尼',
    category: '自然科学与物理',
    mastery: 'amber',
    notes: 'ζ = 1 临界阻尼恰能最快无过冲回到平衡位置。',
    stability: 3.8,
    difficulty: 5.2,
    state: 2,
    reps: 2,
    lapses: 0,
    lastReviewDaysAgo: 1,
    nextReviewDaysFromNow: 3,
    evidences: [
      {
        source: '阻尼振动实验',
        verdict: 'learning',
        summary: '已观察欠阻尼包络线衰减，需进一步对比过阻尼与临界阻尼响应速度。',
        payload: { demo: 'harmonic-motion', sectionId: 'damping-regimes' },
      },
    ],
  },
];

const DEMO_SEED_EDGES: Array<[string, string]> = [
  ['min-heap', 'edge-relaxation'],
  ['bfs-traversal', 'edge-relaxation'],
  ['edge-relaxation', 'dijkstra-shortest-path'],
  ['edge-relaxation', 'astar-heuristic'],
  ['dijkstra-shortest-path', 'astar-heuristic'],
];

/**
 * 将数据库文本列安全规整为合法的三色掌握度状态，未知值降级为 amber。
 */
function toMasteryStatus(raw: string): MasteryStatus {
  if (raw === 'red' || raw === 'amber' || raw === 'green') return raw;
  return 'amber';
}

/**
 * 将数据库证据判定文本安全规整为合法的 EvidenceVerdict 枚举。
 */
function toEvidenceVerdict(raw: string): EvidenceVerdict {
  if (raw === 'weak' || raw === 'learning' || raw === 'mastered') return raw;
  return 'learning';
}

/**
 * 将红/黄/绿掌握状态映射为对应的学习证据判定值。
 */
function masteryToVerdict(mastery: MasteryStatus): EvidenceVerdict {
  if (mastery === 'red') return 'weak';
  if (mastery === 'green') return 'mastered';
  return 'learning';
}

/**
 * 从证据载荷 JSONB 中提取可选的关联会话与活教材章节坐标，组装对外证据模型。
 * @param ev 数据库学习证据记录行
 * @returns
 */
function mapEvidenceRow(ev: typeof learningEvidences.$inferSelect): LearningEvidence {
  const payload = ev.payload ?? {};
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : null;
  const sectionId = typeof payload.sectionId === 'string' ? payload.sectionId : null;
  return {
    id: ev.id,
    conceptId: ev.conceptId,
    source: ev.source,
    verdict: toEvidenceVerdict(ev.verdict),
    summary: ev.summary,
    payload,
    sessionId,
    sectionId,
    createdAt: ev.createdAt.toISOString(),
  };
}

/**
 * 将 Drizzle 概念节点行与证据链列表组装为对外领域模型，并计算实时 FSRS 可提取性。
 * @param row 数据库概念节点行
 * @param evidences 该节点按时间倒序排列的证据列表
 * @returns
 */
function mapConceptRow(
  row: typeof conceptNodes.$inferSelect,
  evidences: LearningEvidence[],
): ConceptNode {
  const fsrsSnapshot: FsrsCardSnapshot = {
    stability: row.fsrsStability,
    difficulty: row.fsrsDifficulty,
    state: row.fsrsState,
    reps: row.fsrsReps,
    lapses: row.fsrsLapses,
    lastReviewAt: row.lastReviewAt,
    nextReviewAt: row.nextReviewAt,
  };

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    mastery: toMasteryStatus(row.mastery),
    notes: row.notes,
    fsrsStability: row.fsrsStability,
    fsrsDifficulty: row.fsrsDifficulty,
    fsrsState: row.fsrsState,
    fsrsReps: row.fsrsReps,
    fsrsLapses: row.fsrsLapses,
    retrievability: computeRetrievabilityPercent(fsrsSnapshot),
    lastReviewAt: row.lastReviewAt ? row.lastReviewAt.toISOString() : null,
    nextReviewAt: row.nextReviewAt ? row.nextReviewAt.toISOString() : null,
    isDemoSeed: row.isDemoSeed,
    sourceSessionId: row.sourceSessionId ?? null,
    sourceSectionId: row.sourceSectionId ?? null,
    evidences,
  };
}

/**
 * 创建基于 PostgreSQL + Drizzle ORM 的知识图谱仓储（含 WITH RECURSIVE DAG 环检测）。
 * @param database PostgreSQL 客户端实例
 * @returns
 */
export function createMemoryRepository(database: DatabaseClient) {
  const { db } = database;
  const prerequisiteNode = alias(conceptNodes, 'prerequisite_node');
  const dependentNode = alias(conceptNodes, 'dependent_node');

  return {
    /**
     * 读取指定用户的完整知识图谱（概念节点、前置依赖边与按时间倒序排列的证据链）。
     * @param userId 当前登录用户 UUID
     * @returns
     */
    async listGraph(userId: string): Promise<MemoryGraphResponse> {
      const [nodeRows, edgeRows, evidenceRows] = await Promise.all([
        db
          .select()
          .from(conceptNodes)
          .where(eq(conceptNodes.userId, userId))
          .orderBy(conceptNodes.createdAt),
        db
          .select({ edge: conceptEdges })
          .from(conceptEdges)
          .innerJoin(prerequisiteNode, eq(conceptEdges.prerequisiteId, prerequisiteNode.id))
          .innerJoin(dependentNode, eq(conceptEdges.dependentId, dependentNode.id))
          .where(and(eq(prerequisiteNode.userId, userId), eq(dependentNode.userId, userId)))
          .orderBy(conceptEdges.createdAt),
        db
          .select({ evidence: learningEvidences })
          .from(learningEvidences)
          .innerJoin(conceptNodes, eq(learningEvidences.conceptId, conceptNodes.id))
          .where(eq(conceptNodes.userId, userId))
          .orderBy(desc(learningEvidences.createdAt)),
      ]);

      const evidencesByConcept = new Map<string, LearningEvidence[]>();
      for (const { evidence } of evidenceRows) {
        const list = evidencesByConcept.get(evidence.conceptId) ?? [];
        list.push(mapEvidenceRow(evidence));
        evidencesByConcept.set(evidence.conceptId, list);
      }

      const nodes: ConceptNode[] = nodeRows.map((row) =>
        mapConceptRow(row, evidencesByConcept.get(row.id) ?? []),
      );
      const edges: ConceptEdge[] = edgeRows.map(({ edge }) => ({
        id: edge.id,
        prerequisiteId: edge.prerequisiteId,
        dependentId: edge.dependentId,
      }));

      return { nodes, edges };
    },

    /**
     * 创建一个新的概念节点并初始化默认 FSRS 参数。
     * @param userId 当前登录用户 UUID
     * @param input 概念节点创建入参
     * @returns
     */
    async createNode(userId: string, input: CreateConceptNodeInput): Promise<ConceptNode> {
      const [inserted] = await db
        .insert(conceptNodes)
        .values({
          userId,
          slug: input.slug,
          title: input.title,
          category: input.category,
          mastery: input.mastery,
          notes: input.notes,
          sourceSessionId: input.sourceSessionId ?? null,
          sourceSectionId: input.sourceSectionId ?? null,
        })
        .returning();

      if (!inserted) {
        throw new Error('Failed to insert concept node');
      }

      return mapConceptRow(inserted, []);
    },

    /**
     * 写前通过 PostgreSQL WITH RECURSIVE 执行有向无环图（DAG）环检测；若无环则写入前置依赖边。
     * 边两端必须都属于当前用户，跨用户或不存在按概念节点不存在处理。
     * @param userId 当前登录用户 UUID
     * @param prerequisiteId 前置概念节点 UUID
     * @param dependentId 依赖该前置概念的高阶概念节点 UUID
     * @returns
     */
    async createEdge(
      userId: string,
      prerequisiteId: string,
      dependentId: string,
    ): Promise<ConceptEdge> {
      return db.transaction(async (tx) => {
        const ownedRows = await tx
          .select({ id: conceptNodes.id })
          .from(conceptNodes)
          .where(
            and(
              eq(conceptNodes.userId, userId),
              inArray(conceptNodes.id, [prerequisiteId, dependentId]),
            ),
          );
        const ownedIds = new Set(ownedRows.map((row) => row.id));
        if (!ownedIds.has(prerequisiteId)) {
          throw new ConceptNotFoundError(prerequisiteId);
        }
        if (!ownedIds.has(dependentId)) {
          throw new ConceptNotFoundError(dependentId);
        }
        if (prerequisiteId === dependentId) {
          throw new DagCycleError('概念节点不能将自身作为前置依赖（检测到自环）。');
        }

        // 检查从 dependentId 出发顺着当前用户的前置依赖边是否能到达 prerequisiteId；若可达，则新增反向边必成环
        const cycleCheck = await tx.execute(sql`
          WITH RECURSIVE reachable(node_id) AS (
            SELECT e.dependent_id
            FROM concept_edges e
            INNER JOIN concept_nodes p ON p.id = e.prerequisite_id AND p.user_id = ${userId}::uuid
            INNER JOIN concept_nodes d ON d.id = e.dependent_id AND d.user_id = ${userId}::uuid
            WHERE e.prerequisite_id = ${dependentId}::uuid
            UNION
            SELECT e.dependent_id
            FROM concept_edges e
            INNER JOIN reachable r ON e.prerequisite_id = r.node_id
            INNER JOIN concept_nodes d ON d.id = e.dependent_id AND d.user_id = ${userId}::uuid
          )
          SELECT 1 AS has_cycle
          FROM reachable
          WHERE node_id = ${prerequisiteId}::uuid
          LIMIT 1
        `);

        if (cycleCheck.rows.length > 0) {
          throw new DagCycleError();
        }

        const [inserted] = await tx
          .insert(conceptEdges)
          .values({ prerequisiteId, dependentId })
          .onConflictDoNothing()
          .returning();

        if (inserted) {
          return {
            id: inserted.id,
            prerequisiteId: inserted.prerequisiteId,
            dependentId: inserted.dependentId,
          };
        }

        const [existing] = await tx
          .select({ edge: conceptEdges })
          .from(conceptEdges)
          .innerJoin(conceptNodes, eq(conceptEdges.prerequisiteId, conceptNodes.id))
          .where(
            and(
              eq(conceptNodes.userId, userId),
              eq(conceptEdges.prerequisiteId, prerequisiteId),
              eq(conceptEdges.dependentId, dependentId),
            ),
          )
          .limit(1);

        const match = existing?.edge;
        if (!match) {
          throw new Error('Failed to upsert concept edge');
        }
        return {
          id: match.id,
          prerequisiteId: match.prerequisiteId,
          dependentId: match.dependentId,
        };
      });
    },

    /**
     * 手动覆盖概念掌握状态或更新学习备注，并在同一事务中同步 FSRS 卡片参数与审计证据记录。
     * 目标节点不属于当前用户时按概念节点不存在处理。
     * @param userId 当前登录用户 UUID
     * @param id 概念节点 UUID
     * @param patch 手动修正字段
     * @returns
     */
    async updateNode(
      userId: string,
      id: string,
      patch: UpdateConceptNodeInput,
    ): Promise<ConceptNode> {
      return db.transaction(async (tx) => {
        const existingRows = await tx
          .select()
          .from(conceptNodes)
          .where(and(eq(conceptNodes.id, id), eq(conceptNodes.userId, userId)))
          .limit(1);
        const current = existingRows[0];
        if (!current) {
          throw new ConceptNotFoundError(id);
        }

        const now = new Date();
        const nextMastery = patch.mastery ?? toMasteryStatus(current.mastery);
        const nextNotes = patch.notes ?? current.notes;
        const nextSourceSessionId =
          patch.sourceSessionId !== undefined ? patch.sourceSessionId : current.sourceSessionId;
        const nextSourceSectionId =
          patch.sourceSectionId !== undefined ? patch.sourceSectionId : current.sourceSectionId;

        let fsrsFields = {
          fsrsStability: current.fsrsStability,
          fsrsDifficulty: current.fsrsDifficulty,
          fsrsState: current.fsrsState,
          fsrsReps: current.fsrsReps,
          fsrsLapses: current.fsrsLapses,
          lastReviewAt: current.lastReviewAt,
          nextReviewAt: current.nextReviewAt,
        };

        if (patch.mastery && patch.mastery !== current.mastery) {
          const updatedFsrs = applyManualMasteryToFsrs(
            {
              stability: current.fsrsStability,
              difficulty: current.fsrsDifficulty,
              state: current.fsrsState,
              reps: current.fsrsReps,
              lapses: current.fsrsLapses,
              lastReviewAt: current.lastReviewAt,
              nextReviewAt: current.nextReviewAt,
            },
            patch.mastery,
            now,
          );
          fsrsFields = {
            fsrsStability: updatedFsrs.stability,
            fsrsDifficulty: updatedFsrs.difficulty,
            fsrsState: updatedFsrs.state,
            fsrsReps: updatedFsrs.reps,
            fsrsLapses: updatedFsrs.lapses,
            lastReviewAt: updatedFsrs.lastReviewAt,
            nextReviewAt: updatedFsrs.nextReviewAt,
          };
        }

        const [updated] = await tx
          .update(conceptNodes)
          .set({
            mastery: nextMastery,
            notes: nextNotes,
            sourceSessionId: nextSourceSessionId,
            sourceSectionId: nextSourceSectionId,
            ...fsrsFields,
            updatedAt: now,
          })
          .where(and(eq(conceptNodes.id, id), eq(conceptNodes.userId, userId)))
          .returning();

        if (!updated) {
          throw new ConceptNotFoundError(id);
        }

        const masteryChanged = Boolean(patch.mastery && patch.mastery !== current.mastery);
        if (masteryChanged || patch.evidenceNote) {
          const summary =
            patch.evidenceNote ?? `学习者手动将掌握状态调整为「${MASTERY_LABELS[nextMastery]}」`;
          await tx.insert(learningEvidences).values({
            conceptId: id,
            source: '手动修正',
            verdict: masteryToVerdict(nextMastery),
            summary,
            payload: {
              previousMastery: current.mastery,
              nextMastery,
              notesUpdated: patch.notes !== undefined,
              ...(nextSourceSessionId ? { sessionId: nextSourceSessionId } : {}),
              ...(nextSourceSectionId ? { sectionId: nextSourceSectionId } : {}),
            },
          });
        }

        const evRows = await tx
          .select({ evidence: learningEvidences })
          .from(learningEvidences)
          .innerJoin(conceptNodes, eq(learningEvidences.conceptId, conceptNodes.id))
          .where(and(eq(learningEvidences.conceptId, id), eq(conceptNodes.userId, userId)))
          .orderBy(desc(learningEvidences.createdAt));

        const evidences: LearningEvidence[] = evRows.map(({ evidence }) =>
          mapEvidenceRow(evidence),
        );

        return mapConceptRow(updated, evidences);
      });
    },

    /**
     * 当当前用户图谱尚为空时，幂等写入该用户专属的免 Key 预置 CS 知识图谱与示例证据链。
     * @param userId 当前登录用户 UUID
     * @returns 本次调用是否触发了种子写入
     */
    async seedDemoGraphIfEmpty(userId: string): Promise<boolean> {
      const existing = await db
        .select({ id: conceptNodes.id })
        .from(conceptNodes)
        .where(eq(conceptNodes.userId, userId))
        .limit(1);
      if (existing.length > 0) return false;

      const nowMs = Date.now();
      const dayMs = 24 * 60 * 60 * 1000;

      await db.transaction(async (tx) => {
        const slugToId = new Map<string, string>();

        for (const spec of DEMO_SEED_NODES) {
          const [inserted] = await tx
            .insert(conceptNodes)
            .values({
              userId,
              slug: spec.slug,
              title: spec.title,
              category: spec.category,
              mastery: spec.mastery,
              notes: spec.notes,
              fsrsStability: spec.stability,
              fsrsDifficulty: spec.difficulty,
              fsrsState: spec.state,
              fsrsReps: spec.reps,
              fsrsLapses: spec.lapses,
              lastReviewAt: new Date(nowMs - spec.lastReviewDaysAgo * dayMs),
              nextReviewAt: new Date(nowMs + spec.nextReviewDaysFromNow * dayMs),
              isDemoSeed: true,
            })
            .onConflictDoNothing()
            .returning();

          if (inserted) {
            slugToId.set(spec.slug, inserted.id);
            for (const ev of spec.evidences) {
              await tx.insert(learningEvidences).values({
                conceptId: inserted.id,
                source: ev.source,
                verdict: ev.verdict,
                summary: ev.summary,
                payload: ev.payload,
              });
            }
          }
        }

        for (const [prereqSlug, depSlug] of DEMO_SEED_EDGES) {
          const prereqId = slugToId.get(prereqSlug);
          const depId = slugToId.get(depSlug);
          if (prereqId && depId) {
            await tx
              .insert(conceptEdges)
              .values({ prerequisiteId: prereqId, dependentId: depId })
              .onConflictDoNothing();
          }
        }
      });

      return true;
    },
  };
}
