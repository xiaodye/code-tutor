import { expect, test } from '@playwright/test';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const TURN_ID = '22222222-2222-4222-8222-222222222222';
const USER_TURN_ID = '33333333-3333-4333-8333-333333333333';

function formatSse(events: Array<{ id: string; payload: unknown }>): string {
  return events
    .map(
      (ev) =>
        `id: ${ev.id}\nevent: ${(ev.payload as { type: string }).type}\ndata: ${JSON.stringify({
          id: ev.id,
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          timestamp: new Date().toISOString(),
          payload: ev.payload,
        })}\n\n`,
    )
    .join('');
}

test.describe('SearXNG research trace & system status panel', () => {
  test('renders collapsible research trace card with done/skipped states and separates SearXNG degradation from core storage health', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const session = {
      id: SESSION_ID,
      title: '联网调研测试会话',
      activeLabId: null,
      modelProvider: 'deepseek',
      modelName: 'deepseek-reasoner',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // PG + Redis healthy while SearXNG is degraded
    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          researchDegraded: true,
          timestamp: '2026-12-31T00:00:00.000Z',
          services: {
            postgres: { ok: true, latencyMs: 4 },
            redis: { ok: true, latencyMs: 2 },
            searxng: { ok: false, latencyMs: 120, error: 'fetch failed' },
          },
        }),
      });
    });

    await page.route('**/api/sessions', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(session),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ sessions: [session] }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ session, turns: [], labs: [] }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      const sse = formatSse([
        {
          id: '1-0',
          payload: {
            type: 'turn_started',
            turnId: TURN_ID,
            sessionId: SESSION_ID,
            userTurnId: USER_TURN_ID,
          },
        },
        {
          id: '2-0',
          payload: {
            type: 'research_step',
            step: {
              stepId: 's1',
              kind: 'search',
              queryOrUrl: 'Raft 多数派交集证明',
              status: 'running',
            },
          },
        },
        {
          id: '3-0',
          payload: {
            type: 'research_step',
            step: {
              stepId: 's1',
              kind: 'search',
              queryOrUrl: 'Raft 多数派交集证明',
              status: 'done',
              resultCount: 4,
              note: '找到 4 条结果',
            },
          },
        },
        {
          id: '4-0',
          payload: {
            type: 'research_step',
            step: {
              stepId: 'f1',
              kind: 'fetch',
              queryOrUrl: 'https://raft.github.io/raft.pdf',
              domain: 'raft.github.io',
              title: 'Raft Consensus Paper',
              status: 'done',
              note: '已提取正文',
            },
          },
        },
        {
          id: '5-0',
          payload: {
            type: 'research_step',
            step: {
              stepId: 'f2',
              kind: 'fetch',
              queryOrUrl: 'https://blocked.example.com/paywall',
              domain: 'blocked.example.com',
              status: 'skipped',
              note: '目标网页返回 HTTP 403，已跳过该来源',
            },
          },
        },
        {
          id: '6-0',
          payload: { type: 'text_delta', delta: '已完成资料调研并跳过不可访问来源。' },
        },
        {
          id: '7-0',
          payload: {
            type: 'turn_completed',
            turnId: TURN_ID,
            text: '已完成资料调研并跳过不可访问来源。',
            thinking: '',
            labId: null,
          },
        },
      ]);

      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Turn-Id': TURN_ID },
        body: sse,
      });
    });

    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();

    // 1. Core PG/Redis healthy means NO red error dot on settings button even though SearXNG is degraded
    await expect(page.getByTestId('settings-health-dot')).toHaveCount(0);

    // 2. Open Settings -> System Status shows PostgreSQL, Redis, and SearXNG side by side
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-status').click();
    await expect(page.getByTestId('health-status-summary')).toContainText(
      'PG + Redis 就绪 · 联网调研降级',
    );
    await expect(page.getByTestId('health-postgres-status')).toContainText('正常');
    await expect(page.getByTestId('health-redis-status')).toContainText('正常');
    await expect(page.getByTestId('health-searxng-status')).toContainText('调研降级');

    // 3. Configure model to send a live message and verify collapsible ResearchTraceCard
    await page.getByTestId('settings-tab-model').click();
    await page.getByTestId('provider-btn-deepseek').click();
    await page.getByTestId('api-key-input').fill('sk-test-research');
    await page.getByTestId('save-model-settings-btn').click();

    await page.getByTestId('chat-input').fill('帮我调研 Raft 多数派交集证明');
    await page.getByTestId('chat-send-btn').click();

    const traceCard = page.getByTestId('research-trace-card');
    await expect(traceCard).toBeVisible();
    await expect(page.getByTestId('research-trace-summary')).toContainText('2 项完成，1 项跳过');

    // Toggle open to inspect step rows
    await page.getByTestId('research-trace-summary').click();
    await expect(page.getByTestId('research-step-s1')).toHaveAttribute('data-status', 'done');
    await expect(page.getByTestId('research-step-f1')).toContainText('Raft Consensus Paper');
    await expect(page.getByTestId('research-step-f2')).toHaveAttribute('data-status', 'skipped');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
