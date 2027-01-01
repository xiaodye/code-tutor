import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const TURN_ID_1 = '22222222-2222-4222-8222-222222222222';
const TURN_ID_2 = '33333333-3333-4333-8333-333333333333';
const USER_TURN_ID = '44444444-4444-4444-8444-444444444444';
const LAB_ID = '55555555-5555-4555-8555-555555555555';

function formatSse(events: Array<{ id: string; turnId: string; payload: unknown }>): string {
  return events
    .map(
      (ev) =>
        `id: ${ev.id}\nevent: ${(ev.payload as { type: string }).type}\ndata: ${JSON.stringify({
          id: ev.id,
          turnId: ev.turnId,
          sessionId: SESSION_ID,
          timestamp: '2026-12-31T00:00:00.000Z',
          payload: ev.payload,
        })}\n\n`,
    )
    .join('');
}

const INTERACTIVE_LAB_HTML = `<!DOCTYPE html>
<html>
<body style="padding: 16px;">
  <h2 id="gen-lab-heading">二分查找实时生成课件</h2>
  <button id="btn-sync" type="button">同步参数</button>
  <button id="btn-stuck" type="button">这里卡住了</button>
  <script>
    document.getElementById('btn-sync').addEventListener('click', function () {
      window.TutorBridge.syncState({ low: 2, high: 5, mid: 3 }, 'slider_adjust');
    });
    document.getElementById('btn-stuck').addEventListener('click', function () {
      window.TutorBridge.emitMilestone('stuck', 'mid 边界更新方向不确定', { low: 2, high: 5, mid: 3 });
    });
  </script>
</body>
</html>`;

test.describe('Issue 06: Independent lab generation auto-switch & TutorBridge syncState/milestone loop', () => {
  test('auto-switches stage on lab_generated, syncs snapshot quietly, and triggers proactive live milestone guidance', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page);
    const snapshotPatchPayloads: unknown[] = [];
    const turnRequests: Array<Record<string, unknown>> = [];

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
      modelProvider: 'anthropic',
      modelName: 'claude-sonnet-4-5',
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
      const body = route.request().postDataJSON() as Record<string, unknown>;
      turnRequests.push(body);

      if (body.milestone) {
        await route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'X-Turn-Id': TURN_ID_2,
          },
          body: formatSse([
            {
              id: '2-1',
              turnId: TURN_ID_2,
              payload: {
                type: 'turn_started',
                turnId: TURN_ID_2,
                sessionId: SESSION_ID,
                userTurnId: USER_TURN_ID,
              },
            },
            {
              id: '2-2',
              turnId: TURN_ID_2,
              payload: {
                type: 'text_delta',
                delta: '收到你的卡壳求助！检查 low=2, high=5 时的区间不变量。',
              },
            },
            {
              id: '2-3',
              turnId: TURN_ID_2,
              payload: {
                type: 'turn_completed',
                turnId: TURN_ID_2,
                text: '收到你的卡壳求助！检查 low=2, high=5 时的区间不变量。',
                thinking: '',
                labId: LAB_ID,
              },
            },
          ]),
        });
        return;
      }

      const generatedLab = {
        id: LAB_ID,
        sessionId: SESSION_ID,
        turnId: TURN_ID_1,
        title: '二分查找实时生成课件',
        objective: '理解二分边界不变量',
        prompt: '生成二分查找指针演示',
        html: INTERACTIVE_LAB_HTML,
        snapshot: null,
        repairCount: 0,
        maxRepairs: 2,
        status: 'ready',
        lastError: null,
        createdAt: '2026-12-31T00:00:00.000Z',
        updatedAt: '2026-12-31T00:00:00.000Z',
      };

      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'X-Turn-Id': TURN_ID_1,
        },
        body: formatSse([
          {
            id: '1-1',
            turnId: TURN_ID_1,
            payload: {
              type: 'turn_started',
              turnId: TURN_ID_1,
              sessionId: SESSION_ID,
              userTurnId: USER_TURN_ID,
            },
          },
          {
            id: '1-2',
            turnId: TURN_ID_1,
            payload: { type: 'lab_generated', lab: generatedLab },
          },
          {
            id: '1-3',
            turnId: TURN_ID_1,
            payload: {
              type: 'text_delta',
              delta: '已为你生成「二分查找实时生成课件」，请动手调节参数。',
            },
          },
          {
            id: '1-4',
            turnId: TURN_ID_1,
            payload: {
              type: 'turn_completed',
              turnId: TURN_ID_1,
              text: '已为你生成「二分查找实时生成课件」，请动手调节参数。',
              thinking: '',
              labId: LAB_ID,
            },
          },
        ]),
      });
    });

    await page.route(`**/api/labs/${LAB_ID}/snapshot`, async (route) => {
      snapshotPatchPayloads.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
    });

    // Start on /memory, then configure a model so a live session is created before generating the lab
    await page.goto('/memory');
    await expect(page.getByTestId('memory-graph-root')).toBeVisible();

    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-model').click();
    await page.getByTestId('provider-btn-anthropic').click();
    await page.getByTestId('api-key-input').fill('sk-ant-e2e');
    await page.getByTestId('save-model-settings-btn').click();

    await page.getByTestId('chat-input').fill('帮我生成一个二分查找交互课件');
    await page.getByTestId('chat-send-btn').click();

    await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_ID}$`));
    await expect(page.getByTestId('lab-history-bar')).toContainText('二分查找实时生成课件');

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#gen-lab-heading')).toHaveText('二分查找实时生成课件');

    // syncState silently persists snapshot without triggering LLM turn
    await frame.locator('#btn-sync').click();
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-general').click();
    await expect(page.getByTestId('bridge-sync-summary')).toContainText('slider_adjust');
    await page.getByTestId('close-settings-btn').click();
    await expect.poll(() => snapshotPatchPayloads.length).toBe(1);
    expect(turnRequests.length).toBe(1);

    // emitMilestone triggers proactive live tutor turn
    await frame.locator('#btn-stuck').click();
    await expect.poll(() => turnRequests.length).toBe(2);
    expect(turnRequests[1]?.milestone).toMatchObject({ kind: 'stuck' });
    await expect(page.getByTestId('chat-messages')).toContainText('收到你的卡壳求助');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
