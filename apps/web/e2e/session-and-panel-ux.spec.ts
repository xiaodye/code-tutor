import { expect, test, type Page } from '@playwright/test';

const SESSION_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_C_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SESSION_NEW_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TURN_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const USER_TURN_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const LAB_ID = '12121212-1212-4121-8121-121212121212';

interface MockSession {
  id: string;
  title: string;
  activeLabId: string | null;
  modelProvider: 'deepseek';
  modelName: 'deepseek-reasoner';
  createdAt: string;
  updatedAt: string;
}

function formatSse(events: Array<{ id: string; sessionId: string; payload: unknown }>): string {
  return events
    .map(
      (ev) =>
        `id: ${ev.id}\nevent: ${(ev.payload as { type: string }).type}\ndata: ${JSON.stringify({
          id: ev.id,
          turnId: TURN_ID,
          sessionId: ev.sessionId,
          timestamp: new Date().toISOString(),
          payload: ev.payload,
        })}\n\n`,
    )
    .join('');
}

async function mockHealth(page: Page) {
  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: new Date().toISOString(),
        services: {
          postgres: { ok: true, latencyMs: 3 },
          redis: { ok: true, latencyMs: 1 },
        },
      }),
    });
  });
}

test.describe('Unified session sidebar (with read-only demos) & collapsible panels', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockHealth(page);
  });

  test('renders unified sidebar with read-only built-in demos, removes topbar demo pills, and opens model modal on new session when unconfigured', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();

    // Desktop defaults to expanded unified sidebar; topbar has no duplicate demo pills
    await expect(page.getByTestId('session-sidebar')).toBeVisible();
    await expect(page.locator('[data-testid^="demo-pill-"]')).toHaveCount(0);

    // Bottom pinned read-only demo section lists all 3 built-in labs without rename/delete controls
    const demoSection = page.getByTestId('demo-sessions-section');
    await expect(demoSection.getByTestId('session-demo-dijkstra')).toBeVisible();
    await expect(demoSection.getByTestId('session-demo-raft')).toBeVisible();
    await expect(demoSection.getByTestId('session-demo-event-loop')).toBeVisible();
    await expect(demoSection.locator('[data-testid^="delete-session-btn-"]')).toHaveCount(0);
    await expect(demoSection.locator('[data-testid^="rename-session-btn-"]')).toHaveCount(0);

    // Read-only demo bar replaces free-text input
    await expect(page.getByTestId('readonly-demo-bar')).toBeVisible();
    await expect(page.getByTestId('chat-input')).toHaveCount(0);

    // Collapsing and re-expanding the read-only demo section works
    await page.getByTestId('demo-sessions-toggle').click();
    await expect(page.getByTestId('session-demo-raft')).toBeHidden();
    await page.getByTestId('demo-sessions-toggle').click();
    await expect(page.getByTestId('session-demo-raft')).toBeVisible();

    // Unconfigured user clicking "新建会话" opens unified Settings modal on model tab
    await page.getByTestId('new-session-btn').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await expect(page.getByTestId('settings-tab-model')).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: '先看内置示例' }).click();
    await expect(page.getByTestId('settings-modal')).toBeHidden();
  });

  test('keeps the chat panel quiet and readable on compact viewports', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    const chatPanel = page.getByTestId('chat-panel');
    await expect(chatPanel).toBeVisible();
    await expect(page.getByTestId('compact-open-sidebar-btn')).toBeVisible();
    await expect(page.getByTestId('bridge-status-strip')).toHaveCount(0);
    await expect(page.getByTestId('chat-readonly-badge')).toHaveCount(0);

    const chatText = await chatPanel.innerText();
    expect(chatText).not.toContain('syncState');
    expect(chatText).not.toContain('milestones');

    // 窄屏保留双栏时，对话区占 60% 高度，避免长期夹在 50% 的矮消息区里
    const panelBox = await chatPanel.boundingBox();
    expect(panelBox).not.toBeNull();
    expect(panelBox!.height / 844).toBeGreaterThan(0.55);
    expect(panelBox!.height / 844).toBeLessThan(0.65);

    // 只读说明完整换行展示，不再被 truncate 截断
    const readonlyMetrics = await page
      .getByTestId('readonly-demo-message')
      .evaluate((el) => ({ clientWidth: el.clientWidth, scrollWidth: el.scrollWidth }));
    expect(readonlyMetrics.scrollWidth).toBeLessThanOrEqual(readonlyMetrics.clientWidth + 1);
  });

  test('supports time-grouped sessions, first-turn auto-title sync, inline rename, read-only demo switching without losing model config, and modal-confirmed deletion edge cases', async ({
    page,
  }) => {
    const now = Date.now();
    const todayIso = new Date(now - 5 * 60_000).toISOString();
    const threeDaysAgoIso = new Date(now - 3 * 24 * 60 * 60_000).toISOString();
    const twentyDaysAgoIso = new Date(now - 20 * 24 * 60 * 60_000).toISOString();

    let sessions: MockSession[] = [
      {
        id: SESSION_A_ID,
        title: '新学习会话',
        activeLabId: null,
        modelProvider: 'deepseek',
        modelName: 'deepseek-reasoner',
        createdAt: todayIso,
        updatedAt: todayIso,
      },
      {
        id: SESSION_B_ID,
        title: '红黑树旋转不变量',
        activeLabId: null,
        modelProvider: 'deepseek',
        modelName: 'deepseek-reasoner',
        createdAt: threeDaysAgoIso,
        updatedAt: threeDaysAgoIso,
      },
      {
        id: SESSION_C_ID,
        title: 'TCP 拥塞控制演进',
        activeLabId: null,
        modelProvider: 'deepseek',
        modelName: 'deepseek-reasoner',
        createdAt: twentyDaysAgoIso,
        updatedAt: twentyDaysAgoIso,
      },
    ];

    let deleteCount = 0;

    await page.route('**/api/sessions', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ sessions }),
        });
        return;
      }
      const created: MockSession = {
        id: SESSION_NEW_ID,
        title: '新学习会话',
        activeLabId: null,
        modelProvider: 'deepseek',
        modelName: 'deepseek-reasoner',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      sessions = [created, ...sessions];
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(created),
      });
    });

    await page.route('**/api/sessions/**', async (route) => {
      const url = new URL(route.request().url());
      const parts = url.pathname.split('/');
      const sessionId = parts[3] ?? '';
      const method = route.request().method();

      if (parts.length === 4 && method === 'GET') {
        const found = sessions.find((s) => s.id === sessionId);
        if (!found) {
          await route.fulfill({ status: 404, body: JSON.stringify({ code: 'SESSION_NOT_FOUND' }) });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            session: found,
            turns:
              found.id === SESSION_B_ID
                ? [
                    {
                      id: '10000000-0000-4000-8000-000000000001',
                      sessionId: found.id,
                      role: 'user',
                      content: '黑高不变量为什么保证 O(log N)？',
                      thinking: '',
                      status: 'completed',
                      toolCalls: [],
                      labId: null,
                      milestoneKind: null,
                      snapshot: null,
                      createdAt: found.updatedAt,
                      updatedAt: found.updatedAt,
                    },
                  ]
                : [],
            labs: [],
          }),
        });
        return;
      }

      if (parts.length === 4 && method === 'PATCH') {
        const body = route.request().postDataJSON() as { title?: string };
        const found = sessions.find((s) => s.id === sessionId);
        if (!found) {
          await route.fulfill({ status: 404, body: JSON.stringify({ code: 'SESSION_NOT_FOUND' }) });
          return;
        }
        const updated: MockSession = {
          ...found,
          title: body.title ?? found.title,
          updatedAt: new Date().toISOString(),
        };
        sessions = sessions.map((s) => (s.id === sessionId ? updated : s));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(updated),
        });
        return;
      }

      if (parts.length === 4 && method === 'DELETE') {
        deleteCount += 1;
        sessions = sessions.filter((s) => s.id !== sessionId);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ deleted: true, id: sessionId }),
        });
        return;
      }

      if (parts.length === 5 && parts[4] === 'turns' && method === 'POST') {
        const body = route.request().postDataJSON() as { message?: string };
        // Mirror backend auto-titling on first user turn
        sessions = sessions.map((s) =>
          s.id === sessionId && s.title === '新学习会话' && body.message
            ? { ...s, title: body.message.slice(0, 36), updatedAt: new Date().toISOString() }
            : s,
        );
        await route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'X-Turn-Id': TURN_ID,
          },
          body: formatSse([
            {
              id: '1-1',
              sessionId,
              payload: {
                type: 'turn_started',
                turnId: TURN_ID,
                sessionId,
                userTurnId: USER_TURN_ID,
              },
            },
            {
              id: '1-2',
              sessionId,
              payload: {
                type: 'text_delta',
                delta: '我们先看看堆序性质和完全二叉树数组下标的关系。',
              },
            },
            {
              id: '1-3',
              sessionId,
              payload: {
                type: 'turn_completed',
                turnId: TURN_ID,
                text: '我们先看看堆序性质和完全二叉树数组下标的关系。',
                thinking: '',
                labId: null,
              },
            },
          ]),
        });
        return;
      }

      await route.continue();
    });

    // Seed model config before loading to enter configured state directly
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'codetutor.modelConfig',
        JSON.stringify({
          provider: 'deepseek',
          model: 'deepseek-reasoner',
          apiKey: 'sk-test-unified',
        }),
      );
    });

    await page.goto('/');

    // 1. Time grouping renders Today / Last 7 Days / Older
    await expect(page.getByTestId('session-group-today')).toContainText('新学习会话');
    await expect(page.getByTestId('session-group-last7days')).toContainText('红黑树旋转不变量');
    await expect(page.getByTestId('session-group-older')).toContainText('TCP 拥塞控制演进');

    // 2. Sending first prompt auto-refreshes title in sidebar & chat header
    await page.getByTestId('chat-input').fill('二叉堆建堆为什么是 O(N)？');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId(`session-item-${SESSION_A_ID}`)).toContainText(
      '二叉堆建堆为什么是 O(N)？',
    );
    await expect(page.getByTestId('chat-panel-title')).toHaveText('二叉堆建堆为什么是 O(N)？');

    // 3. Inline rename updates title via PATCH
    await page.getByTestId(`rename-session-btn-${SESSION_A_ID}`).click();
    const renameInput = page.getByTestId('rename-session-input');
    await expect(renameInput).toBeVisible();
    await renameInput.fill('建堆线性时间证明');
    await renameInput.press('Enter');
    await expect(page.getByTestId(`session-item-${SESSION_A_ID}`)).toContainText(
      '建堆线性时间证明',
    );
    await expect(page.getByTestId('chat-panel-title')).toHaveText('建堆线性时间证明');

    // 4. Visiting a read-only demo does NOT clear model config, and shows "新建会话" CTA
    await page.getByTestId('session-demo-raft').click();
    await expect(page.getByTestId('sidebar-model-summary')).toContainText(
      'deepseek/deepseek-reasoner',
    );
    await expect(page.getByTestId('readonly-demo-bar')).toBeVisible();
    await expect(page.getByTestId('readonly-demo-cta-btn')).toContainText('新建会话');

    // Switch back to personal session A
    await page.getByTestId(`session-item-${SESSION_A_ID}`).click();
    await expect(page.getByTestId('chat-input')).toBeVisible();

    // 5. Delete non-active session C -> dialog confirms cascade warning, cancel keeps it, confirm removes it without switching active session A
    await page.getByTestId(`session-item-${SESSION_C_ID}`).hover();
    await page.getByTestId(`delete-session-btn-${SESSION_C_ID}`).click();
    const dialog = page.getByTestId('delete-session-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('交互课件');
    await expect(dialog).toContainText('无法撤销');
    await expect(dialog).not.toContainText('源码工作区');
    await page.getByTestId('cancel-delete-session-btn').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId(`session-item-${SESSION_C_ID}`)).toBeVisible();
    expect(deleteCount).toBe(0);

    await page.getByTestId(`session-item-${SESSION_C_ID}`).hover();
    await page.getByTestId(`delete-session-btn-${SESSION_C_ID}`).click();
    await page.getByTestId('confirm-delete-session-btn').click();
    await expect(page.getByTestId(`session-item-${SESSION_C_ID}`)).toHaveCount(0);
    await expect(page.getByTestId('chat-panel-title')).toHaveText('建堆线性时间证明');

    // 6. Delete active session A -> automatically switches to adjacent session B
    await page.getByTestId(`delete-session-btn-${SESSION_A_ID}`).click();
    await page.getByTestId('confirm-delete-session-btn').click();
    await expect(page.getByTestId(`session-item-${SESSION_A_ID}`)).toHaveCount(0);
    await expect(page.getByTestId('chat-panel-title')).toHaveText('红黑树旋转不变量');
    await expect(page.getByTestId('chat-messages')).toContainText('黑高不变量');

    // 7. Delete last remaining session B -> enters clean empty ready state; sending a message lazily creates a new session
    await page.getByTestId(`delete-session-btn-${SESSION_B_ID}`).click();
    await page.getByTestId('confirm-delete-session-btn').click();
    await expect(page.getByTestId('sessions-empty-hint')).toBeVisible();
    await expect(page.getByTestId('chat-panel-title')).toHaveText('新学习会话');
    await expect(page.getByTestId('chat-input')).toBeVisible();

    await page.getByTestId('chat-input').fill('惰性创建的新会话问题');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId(`session-item-${SESSION_NEW_ID}`)).toBeVisible();
  });

  test('supports collapsing/expanding all 3 regions, enforces at-least-one-main-panel invariant, persists layout, and handles cross-panel coordination', async ({
    page,
  }) => {
    const sessions: MockSession[] = [
      {
        id: SESSION_A_ID,
        title: '跨面板联动测试',
        activeLabId: null,
        modelProvider: 'deepseek',
        modelName: 'deepseek-reasoner',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    await page.route('**/api/sessions', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ sessions }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_A_ID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ session: sessions[0], turns: [], labs: [] }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_A_ID}/turns`, async (route) => {
      const generatedLab = {
        id: LAB_ID,
        sessionId: SESSION_A_ID,
        turnId: TURN_ID,
        title: '自动展开验证课件',
        objective: '验证右侧舞台自动展开',
        prompt: 'lab',
        html: '<!DOCTYPE html><html><body><h1 id="auto-open-lab">自动展开成功</h1></body></html>',
        snapshot: null,
        repairCount: 0,
        maxRepairs: 2,
        status: 'ready',
        lastError: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'X-Turn-Id': TURN_ID,
        },
        body: formatSse([
          {
            id: '1-1',
            sessionId: SESSION_A_ID,
            payload: {
              type: 'turn_started',
              turnId: TURN_ID,
              sessionId: SESSION_A_ID,
              userTurnId: USER_TURN_ID,
            },
          },
          {
            id: '1-2',
            sessionId: SESSION_A_ID,
            payload: { type: 'lab_generated', lab: generatedLab },
          },
          {
            id: '1-3',
            sessionId: SESSION_A_ID,
            payload: {
              type: 'text_delta',
              delta: '请查看源码 [src/dijkstra.ts:12-20] 并操作右侧课件。',
            },
          },
          {
            id: '1-4',
            sessionId: SESSION_A_ID,
            payload: {
              type: 'turn_completed',
              turnId: TURN_ID,
              text: '请查看源码 [src/dijkstra.ts:12-20] 并操作右侧课件。',
              thinking: '',
              labId: LAB_ID,
            },
          },
        ]),
      });
    });

    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toBeVisible();

    // 1. Collapse left chat panel -> stage fills viewport, stage collapse control is hidden, in-place expand-chat appears
    await page.getByTestId('collapse-chat-btn').click();
    await expect(page.getByTestId('chat-panel')).toHaveCount(0);
    await expect(page.getByTestId('stage-panel')).toBeVisible();
    await expect(page.getByTestId('collapse-stage-btn')).toHaveCount(0);
    await expect(page.getByTestId('expand-chat-btn')).toBeVisible();

    // 2. While chat panel is collapsed, triggering a milestone inside Dijkstra iframe does NOT pop open chat; only shows unread dot
    const dijkstraFrame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(dijkstraFrame.locator('#btn-stuck')).toBeVisible();
    await dijkstraFrame.locator('#btn-stuck').click();
    await expect(page.getByTestId('chat-panel')).toHaveCount(0);
    await expect(page.getByTestId('chat-unread-dot')).toBeVisible();

    // Manually expanding chat via in-place button clears unread dot and reveals milestone reply
    await page.getByTestId('expand-chat-btn').click();
    await expect(page.getByTestId('chat-panel')).toBeVisible();
    await expect(page.getByTestId('chat-unread-dot')).toHaveCount(0);
    await expect(page.getByTestId('chat-message-milestone')).toBeVisible();

    // 3. Collapse sidebar (folds into 52px rail) & collapse stage panel -> chat panel becomes solo centered (max-w-3xl)
    await page.getByTestId('collapse-sidebar-btn').click();
    await expect(page.getByTestId('session-sidebar')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-rail')).toBeVisible();

    await page.getByTestId('collapse-stage-btn').click();
    await expect(page.getByTestId('stage-panel')).toHaveCount(0);
    await expect(page.getByTestId('chat-panel')).toHaveAttribute('data-solo', 'true');
    await expect(page.getByTestId('collapse-chat-btn')).toHaveCount(0);
    await expect(page.getByTestId('expand-stage-btn')).toBeVisible();

    const soloInnerWidth = await page
      .getByTestId('chat-messages-inner')
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(soloInnerWidth).toBeLessThanOrEqual(770);

    // 4. Reload restores persisted collapsed layout (sidebar rail, stage closed, chat open)
    await page.reload();
    await expect(page.getByTestId('sidebar-rail')).toBeVisible();
    await expect(page.getByTestId('session-sidebar')).toHaveCount(0);
    await expect(page.getByTestId('stage-panel')).toHaveCount(0);
    await expect(page.getByTestId('chat-panel')).toBeVisible();

    // 5. Configure model while stage is collapsed -> lab_generated auto-expands stage panel
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('provider-btn-deepseek').click();
    await page.getByTestId('api-key-input').fill('sk-test-cross-panel');
    await page.getByTestId('save-model-settings-btn').click();

    await expect(page.getByTestId('stage-panel')).toHaveCount(0);
    await page.getByTestId('chat-input').fill('生成一个交互课件');
    await page.getByTestId('chat-send-btn').click();

    await expect(page.getByTestId('stage-panel')).toBeVisible();
    await expect(page.getByTestId('lab-history-bar')).toContainText('自动展开验证课件');

    // 6. Collapse stage again -> clicking reopen-message-lab-btn auto-expands stage panel
    await page.getByTestId('collapse-stage-btn').click();
    await expect(page.getByTestId('stage-panel')).toHaveCount(0);

    await page.getByTestId('reopen-message-lab-btn').click();
    await expect(page.getByTestId('stage-panel')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);

    // 7. Bracketed [path:line] text renders as plain text without source-citation-link button
    await expect(page.getByTestId('chat-messages')).toContainText('[src/dijkstra.ts:12-20]');
    await expect(page.getByTestId('source-citation-link')).toHaveCount(0);
  });

  test('defaults sidebar closed on compact (< md) viewports and opens/auto-closes overlay drawer on session pick', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 640, height: 800 });
    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();

    // Compact viewport hides sidebar and 52px rail by default
    await expect(page.getByTestId('session-sidebar')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-rail')).toHaveCount(0);

    // Opening sidebar from main panel top-left shows overlay drawer + backdrop
    await page.getByTestId('compact-open-sidebar-btn').click();
    await expect(page.getByTestId('session-sidebar')).toBeVisible();
    await expect(page.getByTestId('session-sidebar-backdrop')).toBeVisible();

    // Selecting a demo session auto-closes the compact overlay drawer
    await page.getByTestId('session-demo-raft').click();
    await expect(page.getByTestId('session-sidebar')).toHaveCount(0);
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('lesson-title')).toContainText('Raft');
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveAttribute(
      'title',
      'Raft 选主与网络分区模拟器',
    );
  });
});
