import { expect, test, type Page } from '@playwright/test';

const SESSION_ID = 'aaaa1111-1111-4111-8111-111111111111';
const TURN_ID = 'bbbb2222-2222-4222-8222-222222222222';
const LESSON_ID = 'eeee5555-5555-4555-8555-555555555555';

/**
 * 在浏览器 History API 边界记录单页应用的路由写入，用于断言交互不会经过 `/` 产生中间路由。
 * @param page Playwright 页面
 */
async function installHistoryRecorder(page: Page) {
  await page.addInitScript(() => {
    const state = window as unknown as {
      ctNavLog: string[];
      ctResetNavLog: () => void;
    };
    state.ctNavLog = [];
    state.ctResetNavLog = () => {
      state.ctNavLog.length = 0;
    };

    const record = (url?: string | URL | null) => {
      const target = new URL(String(url ?? window.location.href), window.location.origin);
      state.ctNavLog.push(`${target.pathname}${target.search}`);
    };
    const originalPushState = history.pushState.bind(history);
    const originalReplaceState = history.replaceState.bind(history);
    history.pushState = (...args) => {
      record(args[2]);
      return originalPushState(...args);
    };
    history.replaceState = (...args) => {
      record(args[2]);
      return originalReplaceState(...args);
    };
  });
}

test('chat message polish: readable author label, single focus ring, and no route flicker when locating lesson', async ({
  page,
}) => {
  const now = new Date().toISOString();
  const session = {
    id: SESSION_ID,
    title: '交互细节检查',
    activeLabId: null,
    modelProvider: 'deepseek',
    modelName: 'deepseek-reasoner',
    createdAt: now,
    updatedAt: now,
  };
  const lesson = {
    id: LESSON_ID,
    sessionId: SESSION_ID,
    title: '路由与聚焦',
    discipline: '前端工程',
    status: 'ready',
    updatedAt: now,
    sections: [
      {
        sectionId: 'alpha',
        title: '第一节',
        level: 2,
        markdown: '第一节正文。',
      },
      {
        sectionId: 'beta',
        title: '第二节',
        level: 2,
        markdown: '第二节正文。',
      },
    ],
    citations: [],
  };

  await installHistoryRecorder(page);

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
          searxng: { ok: true, latencyMs: 5 },
        },
      }),
    });
  });

  await page.route('**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          email: 'polish@example.com',
          createdAt: now,
        },
      }),
    });
  });

  await page.route('**/api/model-config', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: true,
        config: {
          provider: 'deepseek',
          model: 'deepseek-reasoner',
          hasApiKey: true,
          apiKeyLast4: '1234',
          updatedAt: now,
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
      body: JSON.stringify({
        session,
        turns: [
          {
            id: TURN_ID,
            sessionId: SESSION_ID,
            role: 'assistant',
            content: '已完成本节修订，点击定位可直接回到第二节。',
            thinking: '',
            status: 'completed',
            toolCalls: [],
            researchSteps: [],
            changeCards: [
              {
                cardId: 'card-lesson-1',
                targetType: 'lesson',
                sectionId: 'beta',
                sectionTitle: '第二节',
                summary: '已补充第二节内容',
                changeKind: 'appended',
              },
            ],
            selectionQuote: null,
            labId: null,
            milestoneKind: null,
            snapshot: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
        labs: [],
        lesson,
      }),
    });
  });

  await page.goto(`/sessions/${SESSION_ID}`);
  await expect(page.getByTestId('chat-input')).toBeVisible();
  await expect(page.getByText('已完成本节修订，点击定位可直接回到第二节。')).toBeVisible();

  const author = page.getByTestId('chat-message-author').first();
  await expect(author).toHaveText('Pi 私教');
  await expect(author).toHaveCSS('font-size', '14px');

  const input = page.getByTestId('chat-input');
  await input.focus();
  await expect(input).toHaveCSS('outline-style', 'none');

  await expect(page.getByTestId('lesson-section-beta')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { ctResetNavLog: () => void }).ctResetNavLog();
  });

  await page.getByTestId('lesson-change-card-card-lesson-1').click();
  await expect(page.getByTestId('lesson-section-beta')).toHaveAttribute('data-highlighted', 'true');
  await page.waitForTimeout(200);

  const navigationLog = await page.evaluate(
    () => (window as unknown as { ctNavLog: string[] }).ctNavLog,
  );
  expect(navigationLog).toEqual([]);
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_ID}$`));
});
