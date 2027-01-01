import { randomUUID } from 'node:crypto';
import {
  ConceptEdgeSchema,
  ConceptNodeSchema,
  MemoryGraphResponseSchema,
} from '@warm-tutor/shared';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { users } from '../src/db/schema.js';
import { createIntegrationTestContext, type TestAuthSession } from './harness.js';

describe('Memory Graph FSRS & PostgreSQL WITH RECURSIVE DAG integration', () => {
  const ctx = createIntegrationTestContext();
  const createdUserIds: string[] = [];
  let alice: TestAuthSession;
  let bob: TestAuthSession;

  beforeAll(async () => {
    await runMigrations(ctx.database);
    const suffix = randomUUID();
    alice = await ctx.authenticate(`memory-alice-${suffix}@example.com`);
    createdUserIds.push(alice.userId);
    bob = await ctx.authenticate(`memory-bob-${suffix}@example.com`);
    createdUserIds.push(bob.userId);
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await ctx.database.db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await ctx.cleanup();
  });

  async function requestAs(
    session: TestAuthSession,
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<Response> {
    return await ctx.app.request(path, {
      method: init.method,
      headers: {
        Cookie: session.cookie,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  }

  async function createTestNode(session: TestAuthSession, slugPrefix: string, title: string) {
    const slug = `${slugPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const res = await requestAs(session, '/api/memory/nodes', {
      method: 'POST',
      body: { slug, title, category: '集成测试', mastery: 'amber' },
    });
    expect(res.status).toBe(201);
    return ConceptNodeSchema.parse(await res.json());
  }

  it('rejects unauthenticated access to every memory graph endpoint with 401', async () => {
    const fakeId = '00000000-0000-4000-8000-000000000001';
    expect((await ctx.app.request('/api/memory/graph')).status).toBe(401);
    expect(
      (
        await ctx.app.request('/api/memory/nodes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: 'no-auth', title: '未登录节点' }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await ctx.app.request('/api/memory/edges', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prerequisiteId: fakeId, dependentId: fakeId }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await ctx.app.request(`/api/memory/nodes/${fakeId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mastery: 'green' }),
        })
      ).status,
    ).toBe(401);
  });

  it('auto-seeds an isolated prebuilt CS demo graph per user with ts-fsrs metrics and evidence chains', async () => {
    const aliceRes = await requestAs(alice, '/api/memory/graph');
    expect(aliceRes.status).toBe(200);
    const aliceGraph = MemoryGraphResponseSchema.parse(await aliceRes.json());
    expect(aliceGraph.nodes.length).toBeGreaterThanOrEqual(5);
    expect(aliceGraph.edges.length).toBeGreaterThanOrEqual(4);

    const relaxation = aliceGraph.nodes.find((n) => n.slug === 'edge-relaxation');
    expect(relaxation).toBeDefined();
    expect(relaxation?.evidences.length).toBeGreaterThanOrEqual(1);
    expect(relaxation?.retrievability).toBeGreaterThanOrEqual(0);
    expect(relaxation?.retrievability).toBeLessThanOrEqual(100);

    const bobRes = await requestAs(bob, '/api/memory/graph');
    expect(bobRes.status).toBe(200);
    const bobGraph = MemoryGraphResponseSchema.parse(await bobRes.json());

    // 每个用户都获得自己的演示种子，同一 slug 可在不同用户下重复存在但指向不同节点。
    expect(bobGraph.nodes.map((n) => n.slug).sort()).toEqual(
      aliceGraph.nodes.map((n) => n.slug).sort(),
    );
    const aliceIds = new Set(aliceGraph.nodes.map((n) => n.id));
    expect(bobGraph.nodes.every((n) => !aliceIds.has(n.id))).toBe(true);
    const bobIds = new Set(bobGraph.nodes.map((n) => n.id));
    expect(bobGraph.edges.every((e) => bobIds.has(e.prerequisiteId) && bobIds.has(e.dependentId))).toBe(
      true,
    );
  });

  it('rejects self-loops, direct cycles, and transitive 3-node cycles via PG WITH RECURSIVE', async () => {
    const nodeA = await createTestNode(alice, 'dag-a', 'DAG Node A');
    const nodeB = await createTestNode(alice, 'dag-b', 'DAG Node B');
    const nodeC = await createTestNode(alice, 'dag-c', 'DAG Node C');

    // Valid edge: A -> B
    const ab = await requestAs(alice, '/api/memory/edges', {
      method: 'POST',
      body: { prerequisiteId: nodeA.id, dependentId: nodeB.id },
    });
    expect(ab.status).toBe(201);
    ConceptEdgeSchema.parse(await ab.json());

    // Valid edge: B -> C
    const bc = await requestAs(alice, '/api/memory/edges', {
      method: 'POST',
      body: { prerequisiteId: nodeB.id, dependentId: nodeC.id },
    });
    expect(bc.status).toBe(201);

    // Reject self-loop: A -> A
    const selfLoop = await requestAs(alice, '/api/memory/edges', {
      method: 'POST',
      body: { prerequisiteId: nodeA.id, dependentId: nodeA.id },
    });
    expect(selfLoop.status).toBe(409);
    expect(await selfLoop.json()).toMatchObject({ code: 'DAG_CYCLE_DETECTED' });

    // Reject direct cycle: B -> A
    const directCycle = await requestAs(alice, '/api/memory/edges', {
      method: 'POST',
      body: { prerequisiteId: nodeB.id, dependentId: nodeA.id },
    });
    expect(directCycle.status).toBe(409);
    expect(await directCycle.json()).toMatchObject({ code: 'DAG_CYCLE_DETECTED' });

    // Reject transitive cycle: C -> A
    const transitiveCycle = await requestAs(alice, '/api/memory/edges', {
      method: 'POST',
      body: { prerequisiteId: nodeC.id, dependentId: nodeA.id },
    });
    expect(transitiveCycle.status).toBe(409);
    expect(await transitiveCycle.json()).toMatchObject({ code: 'DAG_CYCLE_DETECTED' });
  });

  it('persists manual mastery override, updated notes, FSRS update, and audit evidence', async () => {
    const node = await createTestNode(alice, 'override', 'Manual Override Target');

    const patchRes = await requestAs(alice, `/api/memory/nodes/${node.id}`, {
      method: 'PATCH',
      body: {
        mastery: 'green',
        notes: '已通过手动推演彻底掌握该概念。',
        evidenceNote: '在记忆图谱抽屉中手动修正为已掌握',
      },
    });
    expect(patchRes.status).toBe(200);
    const updated = ConceptNodeSchema.parse(await patchRes.json());
    expect(updated.mastery).toBe('green');
    expect(updated.notes).toBe('已通过手动推演彻底掌握该概念。');
    expect(updated.fsrsReps).toBeGreaterThanOrEqual(1);
    expect(updated.evidences[0]?.source).toBe('手动修正');

    // Re-read from PostgreSQL to verify full persistence
    const graphRes = await requestAs(alice, '/api/memory/graph?seed=false');
    const graph = MemoryGraphResponseSchema.parse(await graphRes.json());
    const reloaded = graph.nodes.find((n) => n.id === node.id);
    expect(reloaded?.mastery).toBe('green');
    expect(reloaded?.notes).toBe('已通过手动推演彻底掌握该概念。');
  });

  it('persists optional sourceSessionId and sourceSectionId on concept nodes and evidence payloads', async () => {
    const sessionId = '11111111-2222-4333-8444-555555555555';
    const nextSessionId = '66666666-7777-4888-8999-000000000000';
    const slug = `lesson-link-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const createRes = await requestAs(alice, '/api/memory/nodes', {
      method: 'POST',
      body: {
        slug,
        title: '活教材关联测试概念',
        category: '图论算法',
        mastery: 'red',
        sourceSessionId: sessionId,
        sourceSectionId: 'edge-relaxation-proof',
      },
    });
    expect(createRes.status).toBe(201);
    const created = ConceptNodeSchema.parse(await createRes.json());
    expect(created.sourceSessionId).toBe(sessionId);
    expect(created.sourceSectionId).toBe('edge-relaxation-proof');

    const patchRes = await requestAs(alice, `/api/memory/nodes/${created.id}`, {
      method: 'PATCH',
      body: {
        mastery: 'amber',
        sourceSessionId: nextSessionId,
        sourceSectionId: 'negative-weight-counterexample',
        evidenceNote: '在反例章节复盘后掌握度提升至学习中',
      },
    });
    expect(patchRes.status).toBe(200);
    const updated = ConceptNodeSchema.parse(await patchRes.json());
    expect(updated.sourceSessionId).toBe(nextSessionId);
    expect(updated.sourceSectionId).toBe('negative-weight-counterexample');
    expect(updated.evidences[0]?.sessionId).toBe(nextSessionId);
    expect(updated.evidences[0]?.sectionId).toBe('negative-weight-counterexample');
    expect(updated.evidences[0]?.payload).toMatchObject({
      sessionId: nextSessionId,
      sectionId: 'negative-weight-counterexample',
    });

    const graphRes = await requestAs(alice, '/api/memory/graph?seed=false');
    const graph = MemoryGraphResponseSchema.parse(await graphRes.json());
    const reloaded = graph.nodes.find((n) => n.id === created.id);
    expect(reloaded?.sourceSessionId).toBe(nextSessionId);
    expect(reloaded?.sourceSectionId).toBe('negative-weight-counterexample');
    expect(reloaded?.evidences[0]?.sessionId).toBe(nextSessionId);
    expect(reloaded?.evidences[0]?.sectionId).toBe('negative-weight-counterexample');
  });

  it('isolates graphs across users and treats cross-user reads, writes, and edges as not found', async () => {
    const aliceNode = await createTestNode(alice, 'alice-private', 'Alice 私有概念');
    const bobNode = await createTestNode(bob, 'bob-private', 'Bob 私有概念');

    // Bob 的图谱读取不到 Alice 的节点，Alice 的图谱也不包含 Bob 的节点。
    const bobGraph = MemoryGraphResponseSchema.parse(
      await (await requestAs(bob, '/api/memory/graph?seed=false')).json(),
    );
    expect(bobGraph.nodes.some((n) => n.id === aliceNode.id)).toBe(false);
    expect(bobGraph.nodes.some((n) => n.id === bobNode.id)).toBe(true);

    // Bob 无法修改 Alice 的节点（按不存在处理）。
    const crossPatch = await requestAs(bob, `/api/memory/nodes/${aliceNode.id}`, {
      method: 'PATCH',
      body: { mastery: 'green', notes: 'hacked' },
    });
    expect(crossPatch.status).toBe(404);
    expect(await crossPatch.json()).toMatchObject({ code: 'CONCEPT_NOT_FOUND' });

    // Bob 无法用 Alice 的节点建立依赖边（两个方向都按不存在处理）。
    const crossEdgeDep = await requestAs(bob, '/api/memory/edges', {
      method: 'POST',
      body: { prerequisiteId: bobNode.id, dependentId: aliceNode.id },
    });
    expect(crossEdgeDep.status).toBe(404);
    expect(await crossEdgeDep.json()).toMatchObject({ code: 'CONCEPT_NOT_FOUND' });

    const crossEdgePrereq = await requestAs(bob, '/api/memory/edges', {
      method: 'POST',
      body: { prerequisiteId: aliceNode.id, dependentId: bobNode.id },
    });
    expect(crossEdgePrereq.status).toBe(404);
    expect(await crossEdgePrereq.json()).toMatchObject({ code: 'CONCEPT_NOT_FOUND' });

    // 用 Alice 的节点对自身建边也按“节点不存在”处理，不泄露归属信息。
    const crossSelfLoop = await requestAs(bob, '/api/memory/edges', {
      method: 'POST',
      body: { prerequisiteId: aliceNode.id, dependentId: aliceNode.id },
    });
    expect(crossSelfLoop.status).toBe(404);
    expect(await crossSelfLoop.json()).toMatchObject({ code: 'CONCEPT_NOT_FOUND' });

    // Alice 的节点未被修改，且两边图谱都不存在跨用户边。
    const aliceGraph = MemoryGraphResponseSchema.parse(
      await (await requestAs(alice, '/api/memory/graph?seed=false')).json(),
    );
    const aliceReloaded = aliceGraph.nodes.find((n) => n.id === aliceNode.id);
    expect(aliceReloaded?.mastery).toBe('amber');
    expect(aliceReloaded?.notes).toBe('');
    expect(
      aliceGraph.edges.some(
        (e) => e.prerequisiteId === bobNode.id || e.dependentId === bobNode.id,
      ),
    ).toBe(false);
    const bobEdges = bobGraph.edges;
    expect(
      bobEdges.some((e) => e.prerequisiteId === aliceNode.id || e.dependentId === aliceNode.id),
    ).toBe(false);
  });

  it('allows different users to create nodes with the same slug while keeping per-user uniqueness', async () => {
    const slug = `shared-slug-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const aliceRes = await requestAs(alice, '/api/memory/nodes', {
      method: 'POST',
      body: { slug, title: 'Alice 与 Bob 共用 slug', category: '集成测试', mastery: 'amber' },
    });
    expect(aliceRes.status).toBe(201);
    const aliceNode = ConceptNodeSchema.parse(await aliceRes.json());

    const bobRes = await requestAs(bob, '/api/memory/nodes', {
      method: 'POST',
      body: { slug, title: 'Alice 与 Bob 共用 slug', category: '集成测试', mastery: 'amber' },
    });
    expect(bobRes.status).toBe(201);
    const bobNode = ConceptNodeSchema.parse(await bobRes.json());
    expect(bobNode.id).not.toBe(aliceNode.id);
    expect(bobNode.slug).toBe(slug);
  });
});
