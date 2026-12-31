import {
  ConceptEdgeSchema,
  ConceptNodeSchema,
  MemoryGraphResponseSchema,
} from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureMemorySchema } from '../src/db/bootstrap.js';
import { createIntegrationTestContext } from './harness.js';

describe('Memory Graph FSRS & PostgreSQL WITH RECURSIVE DAG integration', () => {
  const ctx = createIntegrationTestContext();
  const createdNodeIds: string[] = [];

  beforeAll(async () => {
    await ensureMemorySchema(ctx.database.pool);
  });

  afterAll(async () => {
    if (createdNodeIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM concept_nodes WHERE id = ANY($1::uuid[])', [
        createdNodeIds,
      ]);
    }
    await ctx.cleanup();
  });

  async function createTestNode(slugPrefix: string, title: string) {
    const slug = `${slugPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const res = await ctx.app.request('/api/memory/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, title, category: '集成测试', mastery: 'amber' }),
    });
    expect(res.status).toBe(201);
    const node = ConceptNodeSchema.parse(await res.json());
    createdNodeIds.push(node.id);
    return node;
  }

  it('auto-seeds prebuilt CS demo graph with ts-fsrs metrics and evidence chains', async () => {
    const res = await ctx.app.request('/api/memory/graph');
    expect(res.status).toBe(200);

    const graph = MemoryGraphResponseSchema.parse(await res.json());
    expect(graph.nodes.length).toBeGreaterThanOrEqual(5);
    expect(graph.edges.length).toBeGreaterThanOrEqual(4);

    const relaxation = graph.nodes.find((n) => n.slug === 'edge-relaxation');
    expect(relaxation).toBeDefined();
    expect(relaxation?.evidences.length).toBeGreaterThanOrEqual(1);
    expect(relaxation?.retrievability).toBeGreaterThanOrEqual(0);
    expect(relaxation?.retrievability).toBeLessThanOrEqual(100);
  });

  it('rejects self-loops, direct cycles, and transitive 3-node cycles via PG WITH RECURSIVE', async () => {
    const nodeA = await createTestNode('dag-a', 'DAG Node A');
    const nodeB = await createTestNode('dag-b', 'DAG Node B');
    const nodeC = await createTestNode('dag-c', 'DAG Node C');

    // Valid edge: A -> B
    const ab = await ctx.app.request('/api/memory/edges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prerequisiteId: nodeA.id, dependentId: nodeB.id }),
    });
    expect(ab.status).toBe(201);
    ConceptEdgeSchema.parse(await ab.json());

    // Valid edge: B -> C
    const bc = await ctx.app.request('/api/memory/edges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prerequisiteId: nodeB.id, dependentId: nodeC.id }),
    });
    expect(bc.status).toBe(201);

    // Reject self-loop: A -> A
    const selfLoop = await ctx.app.request('/api/memory/edges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prerequisiteId: nodeA.id, dependentId: nodeA.id }),
    });
    expect(selfLoop.status).toBe(409);
    expect(await selfLoop.json()).toMatchObject({ code: 'DAG_CYCLE_DETECTED' });

    // Reject direct cycle: B -> A
    const directCycle = await ctx.app.request('/api/memory/edges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prerequisiteId: nodeB.id, dependentId: nodeA.id }),
    });
    expect(directCycle.status).toBe(409);
    expect(await directCycle.json()).toMatchObject({ code: 'DAG_CYCLE_DETECTED' });

    // Reject transitive cycle: C -> A
    const transitiveCycle = await ctx.app.request('/api/memory/edges', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prerequisiteId: nodeC.id, dependentId: nodeA.id }),
    });
    expect(transitiveCycle.status).toBe(409);
    expect(await transitiveCycle.json()).toMatchObject({ code: 'DAG_CYCLE_DETECTED' });
  });

  it('persists manual mastery override, updated notes, FSRS update, and audit evidence', async () => {
    const node = await createTestNode('override', 'Manual Override Target');

    const patchRes = await ctx.app.request(`/api/memory/nodes/${node.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mastery: 'green',
        notes: '已通过手动推演彻底掌握该概念。',
        evidenceNote: '在记忆图谱抽屉中手动修正为已掌握',
      }),
    });
    expect(patchRes.status).toBe(200);
    const updated = ConceptNodeSchema.parse(await patchRes.json());
    expect(updated.mastery).toBe('green');
    expect(updated.notes).toBe('已通过手动推演彻底掌握该概念。');
    expect(updated.fsrsReps).toBeGreaterThanOrEqual(1);
    expect(updated.evidences[0]?.source).toBe('手动修正');

    // Re-read from PostgreSQL to verify full persistence
    const graphRes = await ctx.app.request('/api/memory/graph?seed=false');
    const graph = MemoryGraphResponseSchema.parse(await graphRes.json());
    const reloaded = graph.nodes.find((n) => n.id === node.id);
    expect(reloaded?.mastery).toBe('green');
    expect(reloaded?.notes).toBe('已通过手动推演彻底掌握该概念。');
  });

  it('persists optional sourceSessionId and sourceSectionId on concept nodes and evidence payloads', async () => {
    const sessionId = '11111111-2222-4333-8444-555555555555';
    const nextSessionId = '66666666-7777-4888-8999-000000000000';
    const slug = `lesson-link-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const createRes = await ctx.app.request('/api/memory/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug,
        title: '活教材关联测试概念',
        category: '图论算法',
        mastery: 'red',
        sourceSessionId: sessionId,
        sourceSectionId: 'edge-relaxation-proof',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = ConceptNodeSchema.parse(await createRes.json());
    createdNodeIds.push(created.id);
    expect(created.sourceSessionId).toBe(sessionId);
    expect(created.sourceSectionId).toBe('edge-relaxation-proof');

    const patchRes = await ctx.app.request(`/api/memory/nodes/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mastery: 'amber',
        sourceSessionId: nextSessionId,
        sourceSectionId: 'negative-weight-counterexample',
        evidenceNote: '在反例章节复盘后掌握度提升至学习中',
      }),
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

    const graphRes = await ctx.app.request('/api/memory/graph?seed=false');
    const graph = MemoryGraphResponseSchema.parse(await graphRes.json());
    const reloaded = graph.nodes.find((n) => n.id === created.id);
    expect(reloaded?.sourceSessionId).toBe(nextSessionId);
    expect(reloaded?.sourceSectionId).toBe('negative-weight-counterexample');
    expect(reloaded?.evidences[0]?.sessionId).toBe(nextSessionId);
    expect(reloaded?.evidences[0]?.sectionId).toBe('negative-weight-counterexample');
  });
});
