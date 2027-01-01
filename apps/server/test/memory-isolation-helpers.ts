import { expect } from 'vitest';
import type { IntegrationTestContext, TestAuthSession } from './harness.js';

/** 跨用户图谱隔离深度断言的输入：双方会话、私有节点与所有者节点的原始状态 */
export interface CrossUserMemoryIsolationInput {
  /** 资源所有者 Alice 的已认证会话 */
  alice: TestAuthSession;
  /** 越权访问者 Bob 的已认证会话 */
  bob: TestAuthSession;
  /** Alice 的私有概念节点 id */
  aliceNodeId: string;
  /** Bob 的私有概念节点 id */
  bobNodeId: string;
  /** Alice 节点原始掌握度，用于确认跨用户修改未生效 */
  aliceMastery: string;
  /** Alice 节点原始笔记，用于确认跨用户修改未生效 */
  aliceNotes: string;
}

async function requestAs(
  ctx: IntegrationTestContext,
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

/** 断言未登录访问图谱读取、建节点、建边与改节点端点统一返回 401。 */
export async function expectMemoryGraphRequiresAuth(
  ctx: IntegrationTestContext,
  fakeId: string,
): Promise<void> {
  expect((await ctx.app.request('/api/memory/graph')).status).toBe(401);
  expect(
    (
      await ctx.app.request('/api/memory/nodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'unauthenticated-node', title: '未登录节点' }),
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
}

/**
 * 断言两个用户只能读到各自图谱：Bob 无法读取、修改 Alice 的节点，也无法以任一方向或自环建边；
 * 越权写入不会改动 Alice 的节点，双方图谱均不出现跨用户边。
 */
export async function expectCrossUserMemoryIsolation(
  ctx: IntegrationTestContext,
  input: CrossUserMemoryIsolationInput,
): Promise<void> {
  const { alice, bob, aliceNodeId, bobNodeId, aliceMastery, aliceNotes } = input;

  // Bob 的图谱读取不到 Alice 的节点，也不含任何以 Alice 节点为端点的边。
  const bobGraph = await (await requestAs(ctx, bob, '/api/memory/graph?seed=false')).json();
  expect(bobGraph.nodes.some((node: { id: string }) => node.id === aliceNodeId)).toBe(false);
  expect(bobGraph.nodes.some((node: { id: string }) => node.id === bobNodeId)).toBe(true);
  expect(
    bobGraph.edges.some(
      (edge: { prerequisiteId: string; dependentId: string }) =>
        edge.prerequisiteId === aliceNodeId || edge.dependentId === aliceNodeId,
    ),
  ).toBe(false);

  // Bob 无法修改 Alice 的节点（按不存在处理）。
  const crossPatch = await requestAs(ctx, bob, `/api/memory/nodes/${aliceNodeId}`, {
    method: 'PATCH',
    body: { mastery: 'green', notes: 'hacked' },
  });
  expect(crossPatch.status).toBe(404);
  expect(await crossPatch.json()).toMatchObject({ code: 'CONCEPT_NOT_FOUND' });

  // Bob 无法以任一方向与 Alice 的节点建立依赖边。
  for (const body of [
    { prerequisiteId: bobNodeId, dependentId: aliceNodeId },
    { prerequisiteId: aliceNodeId, dependentId: bobNodeId },
  ]) {
    const crossEdge = await requestAs(ctx, bob, '/api/memory/edges', { method: 'POST', body });
    expect(crossEdge.status).toBe(404);
    expect(await crossEdge.json()).toMatchObject({ code: 'CONCEPT_NOT_FOUND' });
  }

  // 用 Alice 的节点对自身建边也按“节点不存在”处理，不泄露归属信息。
  const crossSelfLoop = await requestAs(ctx, bob, '/api/memory/edges', {
    method: 'POST',
    body: { prerequisiteId: aliceNodeId, dependentId: aliceNodeId },
  });
  expect(crossSelfLoop.status).toBe(404);
  expect(await crossSelfLoop.json()).toMatchObject({ code: 'CONCEPT_NOT_FOUND' });

  // Alice 的节点保持原始状态，且 Alice 的图谱不包含 Bob 的节点或与其相连的边。
  const aliceGraph = await (await requestAs(ctx, alice, '/api/memory/graph?seed=false')).json();
  const aliceReloaded = aliceGraph.nodes.find((node: { id: string }) => node.id === aliceNodeId);
  expect(aliceReloaded?.mastery).toBe(aliceMastery);
  expect(aliceReloaded?.notes).toBe(aliceNotes);
  expect(aliceGraph.nodes.some((node: { id: string }) => node.id === bobNodeId)).toBe(false);
  expect(
    aliceGraph.edges.some(
      (edge: { prerequisiteId: string; dependentId: string }) =>
        edge.prerequisiteId === bobNodeId || edge.dependentId === bobNodeId,
    ),
  ).toBe(false);
}
