import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

test.describe('FSRS Knowledge Graph & React Flow visualization', () => {
  test('renders prebuilt red/amber/green CS DAG, opens evidence chain drawer, and persists manual mastery override', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page);

    // Stateful deterministic mock at the outermost HTTP seam (simulates live PG persistence)
    const graphState = {
      nodes: [
        {
          id: 'n-heap',
          slug: 'min-heap',
          title: '优先队列 (MinHeap)',
          category: '数据结构',
          mastery: 'green',
          notes: 'O(log V) 堆调整',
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
              id: 'e-1',
              conceptId: 'n-heap',
              source: '免 Key 预置基线',
              verdict: 'mastered',
              summary: '准确推导 siftUp 复杂度。',
              payload: {},
              createdAt: '2026-12-29T00:00:00.000Z',
            },
          ],
        },
        {
          id: 'n-relax',
          slug: 'edge-relaxation',
          title: '边松弛 (Relaxation)',
          category: '图论算法',
          mastery: 'red',
          notes: '需要关注重复松弛更新',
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
              id: 'e-2',
              conceptId: 'n-relax',
              source: 'Dijkstra 实验 · 里程碑',
              verdict: 'weak',
              summary: '误以为节点首次入队即最终最短路。',
              payload: {},
              createdAt: '2026-12-30T00:00:00.000Z',
            },
          ],
        },
        {
          id: 'n-dijkstra',
          slug: 'dijkstra-shortest-path',
          title: 'Dijkstra 最短路',
          category: '图论算法',
          mastery: 'amber',
          notes: '非负权图贪心最短路',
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
              id: 'e-3',
              conceptId: 'n-dijkstra',
              source: 'Dijkstra 交互式课件',
              verdict: 'learning',
              summary: '完成绕障寻路。',
              payload: {},
              createdAt: '2026-12-29T10:00:00.000Z',
            },
          ],
        },
      ],
      edges: [
        { id: 'ed-1', prerequisiteId: 'n-heap', dependentId: 'n-relax' },
        { id: 'ed-2', prerequisiteId: 'n-relax', dependentId: 'n-dijkstra' },
      ],
    };

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: { postgres: { ok: true, latencyMs: 3 }, redis: { ok: true, latencyMs: 1 } },
        }),
      });
    });

    await page.route('**/api/memory/graph**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(graphState),
      });
    });

    await page.route('**/api/memory/nodes/*', async (route) => {
      const url = route.request().url();
      const id = url.split('/').pop();
      const body = route.request().postDataJSON() as { mastery?: string; notes?: string };
      const target = graphState.nodes.find((n) => n.id === id);
      if (!target) {
        await route.fulfill({ status: 404, body: '{}' });
        return;
      }
      if (body.mastery) target.mastery = body.mastery;
      if (body.notes !== undefined) target.notes = body.notes;
      target.evidences.unshift({
        id: 'e-manual',
        conceptId: target.id,
        source: '手动修正',
        verdict: target.mastery === 'green' ? 'mastered' : 'learning',
        summary: '学习者手动修正了掌握度。',
        payload: {},
        createdAt: '2026-12-31T00:00:00.000Z',
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(target),
      });
    });

    await page.goto('/memory');

    // 1. React Flow canvas mounts cleanly client-side with red / amber / green nodes
    const graphRoot = page.getByTestId('memory-graph-root');
    await expect(graphRoot).toBeVisible();

    // Beta 标识：图谱工具栏与侧边栏入口均可见，入口无障碍名称明确标注 Beta
    await expect(graphRoot.getByTestId('memory-beta-badge')).toBeVisible();
    await expect(graphRoot.getByTestId('memory-beta-badge')).toHaveText('Beta');

    const sidebarNav = page.getByTestId('session-sidebar').getByTestId('nav-memory-btn');
    await expect(sidebarNav).toBeVisible();
    await expect(sidebarNav).toHaveAttribute('aria-label', '记忆图谱（Beta）');
    await expect(sidebarNav.getByTestId('nav-memory-beta-badge')).toBeVisible();
    await expect(page.getByTestId('nav-memory-badge')).toBeVisible();

    // 侧栏收起为 52px 图标条后 Beta 标记仍可见，且不与到期复习角标重叠
    await page.getByTestId('collapse-sidebar-btn').click();
    const railNav = page.getByTestId('sidebar-rail').getByTestId('nav-memory-btn');
    await expect(railNav).toBeVisible();
    await expect(railNav).toHaveAttribute('aria-label', '记忆图谱（Beta）');
    await expect(railNav.getByTestId('nav-memory-beta-badge')).toBeVisible();
    await expect(railNav.getByTestId('nav-memory-badge')).toBeVisible();
    const betaBox = await railNav.getByTestId('nav-memory-beta-badge').boundingBox();
    const dueBox = await railNav.getByTestId('nav-memory-badge').boundingBox();
    expect(betaBox).not.toBeNull();
    expect(dueBox).not.toBeNull();
    if (betaBox && dueBox) {
      const overlaps =
        betaBox.x < dueBox.x + dueBox.width &&
        dueBox.x < betaBox.x + betaBox.width &&
        betaBox.y < dueBox.y + dueBox.height &&
        dueBox.y < betaBox.y + betaBox.height;
      expect(overlaps).toBe(false);
    }
    await page.getByTestId('expand-sidebar-btn').click();
    await expect(sidebarNav).toBeVisible();

    await expect(page.getByTestId('memory-source-badge')).toContainText('PostgreSQL 实时同步');
    await expect(page.getByTestId('concept-node-min-heap')).toHaveAttribute(
      'data-mastery',
      'green',
    );
    await expect(page.getByTestId('concept-node-edge-relaxation')).toHaveAttribute(
      'data-mastery',
      'red',
    );
    await expect(page.getByTestId('concept-node-dijkstra-shortest-path')).toHaveAttribute(
      'data-mastery',
      'amber',
    );

    // 2. Interactive zoom control works on React Flow canvas
    await expect(page.locator('.react-flow__controls-zoomin')).toBeVisible();
    await page.locator('.react-flow__controls-zoomin').click();

    // 3. Click weak concept node to open evidence chain drawer
    await page.getByTestId('concept-node-edge-relaxation').click();
    await expect(page.getByTestId('concept-detail-drawer')).toBeVisible();
    await expect(page.getByTestId('concept-evidence-list')).toContainText('Dijkstra 实验 · 里程碑');

    // 3. Manually override mastery to green + edit study notes and save
    await page.getByTestId('override-mastery-green').click();
    await page.getByTestId('concept-notes-input').fill('已掌握边松弛与非负权贪心证明。');
    await page.getByTestId('save-concept-override').click();

    await expect(page.getByTestId('concept-saved-badge')).toBeVisible();
    await expect(page.getByTestId('concept-node-edge-relaxation')).toHaveAttribute(
      'data-mastery',
      'green',
    );
    await expect(page.getByTestId('concept-evidence-list')).toContainText('手动修正');

    // 4. Reload /memory and verify persisted mastery survives reload
    await page.reload();
    await expect(page.getByTestId('concept-node-edge-relaxation')).toHaveAttribute(
      'data-mastery',
      'green',
    );

    // 5. Compact viewport: graph toolbar and mobile drawer memory entry both carry a visible Beta marker
    await page.setViewportSize({ width: 640, height: 800 });
    await expect(graphRoot.getByTestId('memory-beta-badge')).toBeVisible();
    await page.getByTestId('compact-open-sidebar-btn').click();
    const compactNav = page.getByTestId('session-sidebar').getByTestId('nav-memory-btn');
    await expect(compactNav).toBeVisible();
    await expect(compactNav).toHaveAttribute('aria-label', '记忆图谱（Beta）');
    await expect(compactNav.getByTestId('nav-memory-beta-badge')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
