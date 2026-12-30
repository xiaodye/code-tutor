import { expect, test } from '@playwright/test';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const LAB_ID_CRASH = '66666666-6666-4666-8666-666666666666';

function formatSse(events: Array<{ id: string; payload: unknown }>): string {
  return events
    .map(
      (ev) =>
        `id: ${ev.id}\nevent: ${(ev.payload as { type: string }).type}\ndata: ${JSON.stringify({
          id: ev.id,
          turnId: LAB_ID_CRASH,
          sessionId: SESSION_ID,
          timestamp: '2026-12-31T00:00:00.000Z',
          payload: ev.payload,
        })}\n\n`,
    )
    .join('');
}

const CRASHING_LAB_HTML = `<!DOCTYPE html>
<html>
<body style="padding: 16px;">
  <div id="crash-lab">Broken Lab v1</div>
  <script>
    setTimeout(function () {
      throw new Error('ReferenceError: renderCanvasGrid is not defined');
    }, 30);
  </script>
</body>
</html>`;

const HEALED_LAB_HTML = `<!DOCTYPE html>
<html>
<body style="padding: 16px;">
  <div id="healed-lab-ok">Self-Healed Lab v2 Ready</div>
</body>
</html>`;

test.describe('Issue 07: Sandbox runtime error capture & Self-Healing circuit breaker', () => {
  test('captures sandbox window.onerror, sends heal request, and hot-replaces iframe srcDoc via SSE', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    let healCallCount = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: { postgres: { ok: true, latencyMs: 2 }, redis: { ok: true, latencyMs: 1 } },
        }),
      });
    });

    await page.route('**/api/sessions', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sessions: [
            {
              id: SESSION_ID,
              title: '自修复验证会话',
              activeLabId: LAB_ID_CRASH,
              activeWorkspaceId: null,
              modelProvider: 'openai',
              modelName: 'gpt-4.1',
              createdAt: '2026-12-31T00:00:00.000Z',
              updatedAt: '2026-12-31T00:00:00.000Z',
            },
          ],
        }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session: {
            id: SESSION_ID,
            title: '自修复验证会话',
            activeLabId: LAB_ID_CRASH,
            activeWorkspaceId: null,
            modelProvider: 'openai',
            modelName: 'gpt-4.1',
            createdAt: '2026-12-31T00:00:00.000Z',
            updatedAt: '2026-12-31T00:00:00.000Z',
          },
          turns: [],
          labs: [
            {
              id: LAB_ID_CRASH,
              sessionId: SESSION_ID,
              turnId: null,
              title: '会抛错的实验课件',
              objective: '验证自修复热替换',
              prompt: '测试抛错捕获',
              html: CRASHING_LAB_HTML,
              snapshot: null,
              repairCount: 0,
              maxRepairs: 2,
              status: 'ready',
              lastError: null,
              createdAt: '2026-12-31T00:00:00.000Z',
              updatedAt: '2026-12-31T00:00:00.000Z',
            },
          ],
        }),
      });
    });

    await page.route(`**/api/labs/${LAB_ID_CRASH}/heal`, async (route) => {
      healCallCount += 1;
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: formatSse([
          {
            id: 'h-1',
            payload: {
              type: 'lab_healing_status',
              labId: LAB_ID_CRASH,
              status: 'healing',
              attempt: 1,
              maxAttempts: 2,
              circuitBroken: false,
              message: '正在自动修复课件（第 1 / 2 次）...',
            },
          },
          {
            id: 'h-2',
            payload: {
              type: 'lab_healed',
              lab: {
                id: LAB_ID_CRASH,
                sessionId: SESSION_ID,
                turnId: null,
                title: '会抛错的实验课件',
                objective: '验证自修复热替换',
                prompt: '测试抛错捕获',
                html: HEALED_LAB_HTML,
                snapshot: null,
                repairCount: 1,
                maxRepairs: 2,
                status: 'ready',
                lastError: null,
                createdAt: '2026-12-31T00:00:00.000Z',
                updatedAt: '2026-12-31T00:00:05.000Z',
              },
            },
          },
          {
            id: 'h-3',
            payload: {
              type: 'lab_healing_status',
              labId: LAB_ID_CRASH,
              status: 'healed',
              attempt: 1,
              maxAttempts: 2,
              circuitBroken: false,
              message: '课件已自动修复（第 1 次）',
            },
          },
        ]),
      });
    });

    await page.addInitScript(() => {
      if (window.self === window.top) {
        window.localStorage.setItem(
          'codetutor.modelConfig',
          JSON.stringify({ provider: 'openai', model: 'gpt-4.1', apiKey: 'sk-heal-test' }),
        );
      }
    });

    await page.goto('/');

    await expect.poll(() => healCallCount).toBe(1);
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#healed-lab-ok')).toHaveText('Self-Healed Lab v2 Ready');
    await expect(page.getByTestId('lab-healed-banner')).toContainText('课件已自动修复');

    const unexpectedPageErrors = pageErrors.filter(
      (msg) => !msg.includes('renderCanvasGrid is not defined'),
    );
    expect(unexpectedPageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('shows degradable error card with manual retry & view source modal when circuit breaker trips', async ({
    page,
  }) => {
    let manualRetries = 0;

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: { postgres: { ok: true, latencyMs: 2 }, redis: { ok: true, latencyMs: 1 } },
        }),
      });
    });

    await page.route('**/api/sessions', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sessions: [
            {
              id: SESSION_ID,
              title: '熔断降级测试',
              activeLabId: LAB_ID_CRASH,
              activeWorkspaceId: null,
              modelProvider: 'openai',
              modelName: 'gpt-4.1',
              createdAt: '2026-12-31T00:00:00.000Z',
              updatedAt: '2026-12-31T00:00:00.000Z',
            },
          ],
        }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session: {
            id: SESSION_ID,
            title: '熔断降级测试',
            activeLabId: LAB_ID_CRASH,
            activeWorkspaceId: null,
            modelProvider: 'openai',
            modelName: 'gpt-4.1',
            createdAt: '2026-12-31T00:00:00.000Z',
            updatedAt: '2026-12-31T00:00:00.000Z',
          },
          turns: [],
          labs: [
            {
              id: LAB_ID_CRASH,
              sessionId: SESSION_ID,
              turnId: null,
              title: '持续失败课件',
              objective: '熔断验证',
              prompt: '熔断验证',
              html: CRASHING_LAB_HTML,
              snapshot: null,
              repairCount: 2,
              maxRepairs: 2,
              status: 'ready',
              lastError: null,
              createdAt: '2026-12-31T00:00:00.000Z',
              updatedAt: '2026-12-31T00:00:00.000Z',
            },
          ],
        }),
      });
    });

    await page.route(`**/api/labs/${LAB_ID_CRASH}/heal`, async (route) => {
      const body = route.request().postDataJSON() as { manualRetry?: boolean };
      if (body.manualRetry) {
        manualRetries += 1;
        await route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
          body: formatSse([
            {
              id: 'm-1',
              payload: {
                type: 'lab_healed',
                lab: {
                  id: LAB_ID_CRASH,
                  sessionId: SESSION_ID,
                  turnId: null,
                  title: '持续失败课件',
                  objective: '熔断验证',
                  prompt: '熔断验证',
                  html: HEALED_LAB_HTML,
                  snapshot: null,
                  repairCount: 3,
                  maxRepairs: 2,
                  status: 'ready',
                  lastError: null,
                  createdAt: '2026-12-31T00:00:00.000Z',
                  updatedAt: '2026-12-31T00:00:10.000Z',
                },
              },
            },
            {
              id: 'm-2',
              payload: {
                type: 'lab_healing_status',
                labId: LAB_ID_CRASH,
                status: 'healed',
                attempt: 3,
                maxAttempts: 2,
                circuitBroken: false,
                message: '手动重试修复成功',
              },
            },
          ]),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: formatSse([
          {
            id: 'cb-1',
            payload: {
              type: 'lab_healing_status',
              labId: LAB_ID_CRASH,
              status: 'failed',
              attempt: 2,
              maxAttempts: 2,
              circuitBroken: true,
              message: '自动修复已达到上限（2 次），已熔断降级。',
            },
          },
        ]),
      });
    });

    await page.addInitScript(() => {
      if (window.self === window.top) {
        window.localStorage.setItem(
          'codetutor.modelConfig',
          JSON.stringify({ provider: 'openai', model: 'gpt-4.1', apiKey: 'sk-breaker-test' }),
        );
      }
    });

    await page.goto('/');

    await expect(page.getByTestId('lab-heal-failed-card')).toBeVisible();
    await expect(page.getByTestId('lab-heal-failed-card')).toContainText('熔断降级');

    await page.getByTestId('lab-view-source-btn').click();
    await expect(page.getByTestId('lab-source-modal')).toContainText('renderCanvasGrid');
    await page.getByRole('button', { name: '关闭源码弹窗' }).click();

    await page.getByTestId('lab-manual-retry-btn').click();
    await expect.poll(() => manualRetries).toBe(1);
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#healed-lab-ok')).toHaveText('Self-Healed Lab v2 Ready');
  });
});
