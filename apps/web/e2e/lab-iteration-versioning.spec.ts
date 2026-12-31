import { expect, test } from '@playwright/test';

const SESSION_ID = '99991111-1111-4111-8111-111111111111';
const TURN_1_ID = '99992222-2222-4222-8222-222222222222';
const TURN_2_ID = '99993333-3333-4333-8333-333333333333';
const USER_TURN_ID = '99994444-4444-4444-8444-444444444444';
const LAB_1_ID = '99995555-5555-4555-8555-555555555555';
const LAB_2_ID = '99996666-6666-4666-8666-666666666666';
const LESSON_ID = '99997777-7777-4777-8777-777777777777';

function sseChunk(turnId: string, id: string, payload: unknown): string {
  return `id: ${id}\nevent: ${(payload as { type: string }).type}\ndata: ${JSON.stringify({
    id,
    turnId,
    sessionId: SESSION_ID,
    timestamp: new Date().toISOString(),
    payload,
  })}\n\n`;
}

test.describe('Lab incremental iteration, version rollback & multi-section labs', () => {
  test('hot-replaces lab v1->v2, rolls back to v1 from toolbar, and mounts a second anchored lab while keeping at most one iframe', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const now = new Date().toISOString();
    const session = {
      id: SESSION_ID,
      title: '宏观通胀与利率',
      activeLabId: LAB_1_ID,
      modelProvider: 'deepseek',
      modelName: 'deepseek-reasoner',
      createdAt: now,
      updatedAt: now,
    };

    const lesson = {
      id: LESSON_ID,
      sessionId: SESSION_ID,
      title: '宏观通胀与利率',
      discipline: '经济学',
      version: 1,
      status: 'ready',
      updatedAt: now,
      sections: [
        {
          sectionId: 'real-rate',
          title: '名义与实际利率',
          level: 2,
          markdown: '费雪方程式核心关系。',
        },
        { sectionId: 'quiz-check', title: '理解自测', level: 2, markdown: '检验学习成果。' },
      ],
      citations: [],
    };

    const labV1 = {
      id: LAB_1_ID,
      sessionId: SESSION_ID,
      turnId: TURN_1_ID,
      title: '费雪方程交互器',
      sectionId: 'real-rate',
      version: 1,
      objective: '观察名义利率变化',
      prompt: 'nominal slider',
      html: '<!doctype html><html><body><h1 id="ver-heading">费雪实验 v1</h1></body></html>',
      snapshot: null,
      repairCount: 0,
      maxRepairs: 2,
      status: 'ready',
      lastError: null,
      createdAt: now,
      updatedAt: now,
      versions: [
        {
          id: '10000000-0000-4000-8000-000000000001',
          labId: LAB_1_ID,
          version: 1,
          summary: '初版交互实验',
          turnId: TURN_1_ID,
          createdAt: now,
        },
      ],
    };

    const labV2 = {
      ...labV1,
      version: 2,
      html: '<!doctype html><html><body><h1 id="ver-heading">费雪实验 v2（含通胀率滑块）</h1></body></html>',
      versions: [
        {
          id: '10000000-0000-4000-8000-000000000002',
          labId: LAB_1_ID,
          version: 2,
          summary: '新增通胀率滑块',
          turnId: TURN_2_ID,
          createdAt: now,
        },
        ...labV1.versions,
      ],
    };

    const lab2 = {
      id: LAB_2_ID,
      sessionId: SESSION_ID,
      turnId: TURN_2_ID,
      title: '费雪效应随堂测验',
      sectionId: 'quiz-check',
      version: 1,
      objective: '巩固实际利率计算',
      prompt: 'quiz',
      html: '<!doctype html><html><body><h1 id="ver-heading">随堂测验实验</h1></body></html>',
      snapshot: null,
      repairCount: 0,
      maxRepairs: 2,
      status: 'ready',
      lastError: null,
      createdAt: now,
      updatedAt: now,
      versions: [],
    };

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: now,
          services: {
            postgres: { ok: true, latencyMs: 3 },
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
        body: JSON.stringify({ session, lesson, lessonRevisions: [], turns: [], labs: [labV1] }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      const sse = [
        sseChunk(TURN_2_ID, '1-0', {
          type: 'turn_started',
          turnId: TURN_2_ID,
          sessionId: SESSION_ID,
          userTurnId: USER_TURN_ID,
        }),
        sseChunk(TURN_2_ID, '2-0', {
          type: 'lab_updated',
          lab: labV2,
          summary: '新增通胀率滑块',
        }),
        sseChunk(TURN_2_ID, '3-0', {
          type: 'lab_placeholder_created',
          lab: { ...lab2, html: '', status: 'generating' },
        }),
        sseChunk(TURN_2_ID, '4-0', {
          type: 'lab_generated',
          lab: lab2,
        }),
        sseChunk(TURN_2_ID, '5-0', {
          type: 'text_delta',
          delta: '已升级为 v2 并新增随堂测验实验。',
        }),
        sseChunk(TURN_2_ID, '6-0', {
          type: 'turn_completed',
          turnId: TURN_2_ID,
          text: '已升级为 v2 并新增随堂测验实验。',
          thinking: '',
          labId: LAB_1_ID,
        }),
      ].join('');

      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Turn-Id': TURN_2_ID },
        body: sse,
      });
    });

    await page.route(`**/api/labs/${LAB_1_ID}/versions/restore`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...labV1, versions: labV2.versions }),
      });
    });

    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible({
      timeout: 15_000,
    });

    await page.getByTestId('sidebar-model-btn').click();
    await page.getByTestId('provider-btn-deepseek').click();
    await page.getByTestId('api-key-input').fill('sk-test-iter');
    await page.getByTestId('save-model-settings-btn').click();

    await expect(page.getByTestId('lesson-title')).toHaveText('宏观通胀与利率');

    // Trigger lab iteration + second lab creation
    await page.getByTestId('chat-input').fill('加通胀率滑块并在自测章节加一个测验');
    await page.getByTestId('chat-send-btn').click();

    // Verify both section-anchored lab cards appear in reading mode with ZERO iframes
    await expect(page.getByTestId(`lab-anchor-card-${LAB_1_ID}`)).toBeVisible();
    await expect(page.getByTestId(`lab-anchor-card-${LAB_2_ID}`)).toBeVisible();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(0);

    // Open first lab -> shows v2 hot-replaced content & single iframe
    await page.getByTestId(`lab-card-open-${LAB_1_ID}`).click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    await expect(page.getByTestId('lab-version-badge')).toHaveText('v2');
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#ver-heading')).toHaveText('费雪实验 v2（含通胀率滑块）');

    // Roll back to v1 via toolbar button
    await page.getByTestId('lab-undo-version-btn').click();
    await expect(page.getByTestId('lab-version-badge')).toHaveText('v1');
    await expect(frame.locator('#ver-heading')).toHaveText('费雪实验 v1');

    // Switch to second lab in interactive lab view -> STILL strictly at most one iframe and no split mode!
    await expect(page.getByTestId('stage-mode-split')).toHaveCount(0);
    await page.getByTestId(`history-lab-btn-${LAB_2_ID}`).click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    await expect(frame.locator('#ver-heading')).toHaveText('随堂测验实验');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
