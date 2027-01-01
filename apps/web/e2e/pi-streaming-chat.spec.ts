import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';
import { expectSavedModel, openSettingsTab } from './support/settings';
import { expectMermaidRendered } from './support/waits';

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
          timestamp: '2026-12-31T00:00:00.000Z',
          payload: ev.payload,
        })}\n\n`,
    )
    .join('');
}

test.describe('Issue 05: Model settings & live Pi streaming SSE chat', () => {
  test('switches from no-key demo to live Pi tutor, streams thinking + text, and switches back to demo', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page);

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: {
            postgres: { ok: true, latencyMs: 3 },
            redis: { ok: true, latencyMs: 1 },
          },
        }),
      });
    });

    const createdSession = {
      id: SESSION_ID,
      title: '新学习会话',
      activeLabId: null,
      modelProvider: 'deepseek',
      modelName: 'deepseek-reasoner',
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    };
    let sessionCreated = false;

    await page.route('**/api/sessions', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ sessions: sessionCreated ? [createdSession] : [] }),
        });
        return;
      }
      sessionCreated = true;
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(createdSession),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ session: createdSession, lesson: null, turns: [], labs: [] }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      const sse = formatSse([
        {
          id: '1-1',
          payload: {
            type: 'turn_started',
            turnId: TURN_ID,
            sessionId: SESSION_ID,
            userTurnId: USER_TURN_ID,
          },
        },
        {
          id: '1-2',
          payload: { type: 'thinking_delta', delta: '先诊断学习者对非负权边贪心性质的理解。' },
        },
        {
          id: '1-3',
          payload: {
            type: 'text_delta',
            delta: '先别急着背结论：如果图里存在负权边，出队节点的距离还有可能被缩短吗？',
          },
        },
        {
          id: '1-5',
          payload: {
            type: 'turn_completed',
            turnId: TURN_ID,
            text: '先别急着背结论：如果图里存在负权边，出队节点的距离还有可能被缩短吗？',
            thinking: '先诊断学习者对非负权边贪心性质的理解。',
            labId: null,
          },
        },
      ]);
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'X-Turn-Id': TURN_ID,
        },
        body: sse,
      });
    });

    await page.goto('/app');
    await expectMermaidRendered(page);

    // Open unified settings, choose DeepSeek + API Key -> activate live mode
    await openSettingsTab(page, 'model');
    await page.getByTestId('provider-btn-deepseek').click();
    await page.getByTestId('api-key-input').fill('sk-deepseek-test');
    await page.getByTestId('save-model-settings-btn').click();

    await expectSavedModel(page, 'deepseek/deepseek-reasoner');
    await expect(page.getByTestId('session-sidebar')).toBeVisible();
    await expect(page.getByTestId(`session-item-${SESSION_ID}`)).toBeVisible();

    // Send live Socratic prompt and verify thinking + text
    await page.getByTestId('chat-input').fill('为什么 Dijkstra 不能处理负权边？');
    await page.getByTestId('chat-send-btn').click();

    await expect(page.getByTestId('chat-thinking-block')).toBeVisible();
    await expect(page.getByTestId('chat-messages')).toContainText('负权边');

    // Clear model config cleanly and fall back to read-only demo session
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-model').click();
    await page.getByTestId('switch-to-demo-btn').click();
    await expect(page.getByTestId('settings-modal')).toBeHidden();
    await expectSavedModel(page, '未配置模型');
    await expect(page.getByTestId('readonly-demo-bar')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
