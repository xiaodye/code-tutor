import { expect, test } from '@playwright/test';

const SESSION_ID = '77771111-1111-4111-8111-111111111111';
const LESSON_ID = '77772222-2222-4222-8222-222222222222';
const LAB_ID = '77773333-3333-4333-8333-333333333333';

test.describe('Issue 04: Failed lab guard & one-click regenerate recovery', () => {
  test('never mounts sandbox iframe for a failed lab, shows error + regenerate button on both anchor card and lab stage, and recovers on regenerate', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    let regenerateCalls = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const now = new Date().toISOString();
    const session = {
      id: SESSION_ID,
      title: '快速排序交互式课件',
      activeLabId: LAB_ID,
      modelProvider: 'deepseek',
      modelName: 'deepseek-chat',
      createdAt: now,
      updatedAt: now,
    };

    const lesson = {
      id: LESSON_ID,
      sessionId: SESSION_ID,
      title: '快速排序分区直觉',
      discipline: '算法与数据结构',
      status: 'ready',
      updatedAt: now,
      sections: [
        {
          sectionId: 'partition',
          title: '双指针分区',
          level: 2,
          markdown: '通过双指针维护小于基准与大于基准的区间不变量。',
        },
      ],
      citations: [],
    };

    const failedLab = {
      id: LAB_ID,
      sessionId: SESSION_ID,
      turnId: null,
      title: '快排分区交互演示',
      sectionId: 'partition',
      objective: '观察基准元素归位过程',
      prompt: 'quicksort partition stepper',
      html: '',
      snapshot: null,
      repairCount: 0,
      maxRepairs: 2,
      status: 'failed',
      lastError:
        '交互式课件 HTML 校验未通过（已自动定向重试 1 次）：第 1 个内联 <script> 存在 JavaScript 语法错误',
      createdAt: now,
      updatedAt: now,
    };

    const readyLab = {
      ...failedLab,
      status: 'ready',
      html: '<!DOCTYPE html><html><body><h1 id="regen-ok-heading">快排交互式课件已重新生成就绪</h1></body></html>',
      lastError: null,
      updatedAt: new Date(Date.now() + 5000).toISOString(),
    };

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: now,
          services: {
            postgres: { ok: true, latencyMs: 2 },
            redis: { ok: true, latencyMs: 1 },
            searxng: { ok: true, latencyMs: 10 },
          },
        }),
      });
    });

    await page.route('**/api/sessions', async (route) => {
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
        body: JSON.stringify({ session, lesson, turns: [], labs: [failedLab] }),
      });
    });

    await page.route(`**/api/labs/${LAB_ID}/regenerate`, async (route) => {
      regenerateCalls += 1;
      const body = route.request().postDataJSON() as { modelConfig?: { provider?: string } };
      expect(body.modelConfig?.provider).toBe('deepseek');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(readyLab),
      });
    });

    await page.addInitScript(() => {
      if (window.self === window.top) {
        window.localStorage.setItem(
          'codetutor.modelConfig',
          JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', apiKey: 'sk-regen-test' }),
        );
      }
    });

    await page.goto('/');

    // 1. In reading mode, anchor card shows failed status, error reason, and "重新生成" button (no broken iframe)
    await expect(page.getByTestId(`lab-anchor-card-${LAB_ID}`)).toHaveAttribute(
      'data-lab-status',
      'failed',
    );
    await expect(page.getByTestId(`lab-card-error-${LAB_ID}`)).toContainText('JavaScript 语法错误');
    await expect(page.getByTestId(`lab-card-regenerate-${LAB_ID}`)).toBeVisible();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(0);

    // 2. Switching to interactive lab stage shows failure view instead of mounting broken sandbox iframe
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('lab-generation-failed-view')).toBeVisible();
    await expect(page.getByTestId('lab-generation-failed-reason')).toContainText(
      'JavaScript 语法错误',
    );
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(0);

    // 3. Clicking "重新生成" calls POST /api/labs/:id/regenerate and seamlessly renders the new lab
    await page.getByTestId('lab-regenerate-btn').click();
    await expect.poll(() => regenerateCalls).toBe(1);
    await expect(page.getByTestId('lab-generation-failed-view')).toHaveCount(0);
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#regen-ok-heading')).toHaveText('快排交互式课件已重新生成就绪');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
