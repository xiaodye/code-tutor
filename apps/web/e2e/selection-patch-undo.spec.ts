import { expect, test } from '@playwright/test';

const SESSION_ID = '1111aaaa-1111-4111-8111-111111111111';
const TURN_1_ID = '2222bbbb-2222-4222-8222-222222222222';
const TURN_2_ID = '3333cccc-3333-4333-8333-333333333333';
const USER_TURN_ID = '4444dddd-4444-4444-8444-444444444444';
const LESSON_ID = '5555eeee-5555-4555-8555-555555555555';

function sseChunk(turnId: string, id: string, payload: unknown): string {
  return `id: ${id}\nevent: ${(payload as { type: string }).type}\ndata: ${JSON.stringify({
    id,
    turnId,
    sessionId: SESSION_ID,
    timestamp: new Date().toISOString(),
    payload,
  })}\n\n`;
}

test.describe('Selection QA, partial patch highlight, one-click undo & message distillation', () => {
  test('selects lesson text to quote into collapsed chat, applies partial patch highlight, undoes modification, and distills Q&A message', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const session = {
      id: SESSION_ID,
      title: '牛顿力学三大定律',
      activeLabId: null,
      modelProvider: 'deepseek',
      modelName: 'deepseek-reasoner',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const lessonV1 = {
      id: LESSON_ID,
      sessionId: SESSION_ID,
      title: '牛顿力学三大定律',
      discipline: '物理学',
      version: 1,
      status: 'ready',
      updatedAt: new Date().toISOString(),
      sections: [
        {
          sectionId: 'first-law',
          title: '惯性定律',
          level: 2,
          markdown: '不受外力时物体保持静止或匀速直线运动状态。',
        },
        {
          sectionId: 'second-law',
          title: '加速度定律',
          level: 2,
          markdown: '在质量恒定假设下合外力满足牛顿第二定律。',
        },
      ],
      citations: [],
    };

    const lessonV2 = {
      ...lessonV1,
      version: 2,
      sections: [
        lessonV1.sections[0]!,
        {
          ...lessonV1.sections[1]!,
          markdown:
            '在质量恒定假设下合外力满足牛顿第二定律。\n\n变质量火箭系统需使用动量变化率形式。',
        },
      ],
    };

    const capturedTurnBodies: Array<{ message?: string; selectionQuote?: unknown }> = [];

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
            searxng: { ok: true, latencyMs: 12 },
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
          lesson: lessonV1,
          lessonRevisions: [
            {
              id: '66660000-0000-4000-8000-000000000001',
              version: 1,
              summary: '初版活教材',
              affectedSectionIds: ['first-law', 'second-law'],
              changeKind: 'created',
              turnId: TURN_1_ID,
              createdAt: new Date().toISOString(),
            },
          ],
          turns: [
            {
              id: TURN_1_ID,
              sessionId: SESSION_ID,
              role: 'assistant',
              content: '一个很有启发的小结论：惯性系里加速度与合外力严格同向。',
              thinking: '',
              status: 'completed',
              toolCalls: [],
              researchSteps: [],
              changeCards: [],
              selectionQuote: null,
              labId: null,
              milestoneKind: null,
              snapshot: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          labs: [],
        }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      const reqBody = route.request().postDataJSON() as {
        message?: string;
        selectionQuote?: unknown;
      };
      capturedTurnBodies.push(reqBody);

      const sse = [
        sseChunk(TURN_2_ID, '1-0', {
          type: 'turn_started',
          turnId: TURN_2_ID,
          sessionId: SESSION_ID,
          userTurnId: USER_TURN_ID,
        }),
        sseChunk(TURN_2_ID, '2-0', {
          type: 'lesson_updated',
          lesson: lessonV2,
          affectedSectionIds: ['second-law'],
          changeKind: 'appended',
          summary: '补充了变质量火箭反例',
        }),
        sseChunk(TURN_2_ID, '3-0', {
          type: 'lesson_change_card',
          card: {
            cardId: 'card-patch-1',
            targetType: 'lesson',
            sectionId: 'second-law',
            sectionTitle: '加速度定律',
            version: 2,
            summary: '补充了变质量火箭反例',
            changeKind: 'appended',
          },
        }),
        sseChunk(TURN_2_ID, '4-0', {
          type: 'text_delta',
          delta: '好问题！我已在第二节补充变质量火箭的反例说明。',
        }),
        sseChunk(TURN_2_ID, '5-0', {
          type: 'turn_completed',
          turnId: TURN_2_ID,
          text: '好问题！我已在第二节补充变质量火箭的反例说明。',
          thinking: '',
          labId: null,
        }),
      ].join('');

      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Turn-Id': TURN_2_ID },
        body: sse,
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}/lesson/restore`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          lesson: { ...lessonV1, version: 3 },
          revision: {
            id: '66660000-0000-4000-8000-000000000003',
            version: 3,
            summary: '已撤销并恢复至 v1 内容',
            affectedSectionIds: ['first-law', 'second-law'],
            changeKind: 'undone',
            turnId: null,
            createdAt: new Date().toISOString(),
          },
          revisions: [
            {
              id: '66660000-0000-4000-8000-000000000003',
              version: 3,
              summary: '已撤销并恢复至 v1 内容',
              affectedSectionIds: ['first-law', 'second-law'],
              changeKind: 'undone',
              turnId: null,
              createdAt: new Date().toISOString(),
            },
          ],
          affectedSectionIds: ['first-law', 'second-law'],
        }),
      });
    });

    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible({
      timeout: 15_000,
    });

    // Enable live mode -> loads seeded Newton living textbook
    await page.getByTestId('sidebar-model-btn').click();
    await page.getByTestId('provider-btn-deepseek').click();
    await page.getByTestId('api-key-input').fill('sk-test-patch');
    await page.getByTestId('save-model-settings-btn').click();

    await expect(page.getByTestId('lesson-title')).toHaveText('牛顿力学三大定律');

    // Collapse chat panel to verify quoting auto-expands it
    await page.getByTestId('collapse-chat-btn').click();
    await expect(page.getByTestId('chat-panel')).toHaveCount(0);

    // Perform real browser Selection inside second-law paragraph and trigger mouseup
    await page.evaluate(() => {
      const p = document.querySelector('[data-testid="lesson-section-second-law"] p');
      if (!p || !p.firstChild) throw new Error('second-law paragraph missing');
      const range = document.createRange();
      range.setStart(p.firstChild, 0);
      range.setEnd(p.firstChild, 12);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    await expect(page.getByTestId('selection-action-bar')).toBeVisible();
    await page.getByTestId('selection-ask-btn').click();

    // Auto-expands chat panel and displays quote chip
    await expect(page.getByTestId('chat-panel')).toBeVisible();
    await expect(page.getByTestId('selection-quote-chip')).toContainText('加速度定律');

    await page.getByTestId('chat-input').fill('火箭发射时这个假设成立吗？');
    await page.getByTestId('chat-send-btn').click();

    expect(capturedTurnBodies[0]?.selectionQuote).toMatchObject({
      sectionId: 'second-law',
      intent: 'ask',
    });

    // Partial patch highlights changed section with badge and change banner
    await expect(page.getByTestId('lesson-section-second-law')).toHaveAttribute(
      'data-change-kind',
      'appended',
    );
    await expect(page.getByTestId('lesson-section-change-badge-second-law')).toContainText(
      '新补充',
    );
    await expect(page.getByTestId('lesson-section-second-law')).toContainText('变质量火箭系统');

    // One-click undo restores v1 content
    await page.getByTestId('lesson-undo-btn').click();
    await expect(page.getByTestId('lesson-section-second-law')).not.toContainText('变质量火箭系统');
    await expect(page.getByTestId('lesson-recent-change-banner')).toContainText('已撤销');

    // After undo, no pending revision remains -> undo button hides (no flip-flop), history stays reachable
    await expect(page.getByTestId('lesson-undo-btn')).toHaveCount(0);
    await page.getByTestId('lesson-history-btn').click();
    await expect(page.getByTestId('lesson-history-popover')).toBeVisible();
    await expect(page.getByTestId('lesson-revision-item-3')).toContainText('已恢复');
    await page.getByTestId('lesson-history-btn').click();
    await expect(page.getByTestId('lesson-history-popover')).toHaveCount(0);

    // Dismiss highlight banner
    await page.getByTestId('dismiss-lesson-change-btn').click();
    await expect(page.getByTestId('lesson-recent-change-banner')).toHaveCount(0);

    // Click "沉淀到教材" on the temporary Q&A message
    await page.getByTestId('distill-to-lesson-btn').first().click();
    expect(capturedTurnBodies[1]?.message).toContain('patch_living_textbook');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
