import { expect, test, type Page } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

const SESSION_ID = 'aaaa1111-1111-4111-8111-111111111111';
const TURN_ID = 'bbbb2222-2222-4222-8222-222222222222';
const USER_TURN_ID = 'cccc3333-3333-4333-8333-333333333333';
const LAB_ID = 'dddd4444-4444-4444-8444-444444444444';
const LESSON_ID = 'eeee5555-5555-4555-8555-555555555555';
const NOW = '2026-12-31T00:00:00.000Z';

function sseChunk(id: string, payload: unknown): string {
  return `id: ${id}\nevent: ${(payload as { type: string }).type}\ndata: ${JSON.stringify({
    id,
    turnId: TURN_ID,
    sessionId: SESSION_ID,
    timestamp: NOW,
    payload,
  })}\n\n`;
}

function makeSession() {
  return {
    id: SESSION_ID,
    title: '复利与 72 法则',
    activeLabId: null,
    modelProvider: 'deepseek',
    modelName: 'deepseek-reasoner',
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function makeCitation() {
  return {
    index: 1,
    title: 'Rule of 72 Guide',
    url: 'https://example.com/rule-72',
    domain: 'example.com',
  };
}

function makeFirstBatchLesson() {
  return {
    id: LESSON_ID,
    sessionId: SESSION_ID,
    title: '复利与 72 法则',
    subtitle: '从指数增长直觉到通胀折现',
    discipline: '金融与经济学',
    status: 'ready',
    updatedAt: NOW,
    sections: [
      {
        sectionId: 'intuition',
        title: '指数增长直觉',
        level: 2,
        markdown: '本金按复利滚存时终值 $FV = P(1+r)^t$ [1]。',
      },
    ],
    citations: [makeCitation()],
  };
}

function makeSecondBatchLesson() {
  const first = makeFirstBatchLesson();
  return {
    ...first,
    sections: [
      ...first.sections,
      {
        sectionId: 'rule-72',
        title: '72 法则与实验',
        level: 2,
        markdown: '翻倍时间近似满足 $t \\approx 72 / (100r)$ [1]。',
      },
    ],
  };
}

function makeReadyLab() {
  return {
    id: LAB_ID,
    sessionId: SESSION_ID,
    turnId: TURN_ID,
    title: '复利增长交互曲线',
    sectionId: 'rule-72',
    objective: '拖动年利率对比单利与复利差异',
    prompt: 'Draw compound curve',
    html: '<!doctype html><html><body><h1 id="ready-lab-heading">复利实验已就绪</h1></body></html>',
    snapshot: null,
    repairCount: 0,
    maxRepairs: 2,
    status: 'ready',
    lastError: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

async function installCommonRoutes(
  page: Page,
  lesson: ReturnType<typeof makeFirstBatchLesson> | null,
) {
  const session = makeSession();
  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: NOW,
        services: {
          postgres: { ok: true, latencyMs: 3 },
          redis: { ok: true, latencyMs: 1 },
          searxng: { ok: true, latencyMs: 18 },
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
      body: JSON.stringify({ session, lesson, turns: [], labs: [] }),
    });
  });
}

test.describe('Living textbook saved chapter batches', () => {
  test('shows a complete first batch, then keeps earlier sections and citations when the second batch is saved', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page, {
      modelConfig: { provider: 'deepseek', model: 'deepseek-reasoner' },
    });
    await installCommonRoutes(page, null);
    const firstLesson = makeFirstBatchLesson();
    const fullLesson = makeSecondBatchLesson();
    const readyLab = makeReadyLab();

    let turnRequests = 0;
    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      turnRequests += 1;
      const body =
        turnRequests === 1
          ? [
              sseChunk('1-0', {
                type: 'turn_started',
                turnId: TURN_ID,
                sessionId: SESSION_ID,
                userTurnId: USER_TURN_ID,
              }),
              sseChunk('2-0', {
                type: 'lesson_updated',
                lesson: firstLesson,
                affectedSectionIds: ['intuition'],
                changeKind: 'created',
                summary: '已保存第一批章节',
              }),
              sseChunk('3-0', {
                type: 'lesson_change_card',
                card: {
                  cardId: 'card-lesson-first',
                  targetType: 'lesson',
                  sectionId: 'intuition',
                  sectionTitle: '指数增长直觉',
                  summary: '已保存第一批章节',
                  changeKind: 'created',
                },
              }),
              sseChunk('4-0', {
                type: 'text_delta',
                delta: '第一批章节已经可以阅读。',
              }),
              sseChunk('5-0', {
                type: 'turn_completed',
                turnId: TURN_ID,
                text: '第一批章节已经可以阅读。',
                thinking: '',
                labId: null,
              }),
            ].join('')
          : [
              sseChunk('6-0', {
                type: 'turn_started',
                turnId: TURN_ID,
                sessionId: SESSION_ID,
                userTurnId: USER_TURN_ID,
              }),
              sseChunk('7-0', {
                type: 'tool_start',
                toolCallId: 'tc-batch-2',
                toolName: 'patch_living_textbook',
                label: '正在局部修订活教材...',
              }),
              sseChunk('8-0', {
                type: 'lesson_updated',
                lesson: fullLesson,
                affectedSectionIds: ['rule-72'],
                changeKind: 'inserted',
                summary: '追加第二批章节',
              }),
              sseChunk('9-0', {
                type: 'lesson_change_card',
                card: {
                  cardId: 'card-lesson-second',
                  targetType: 'lesson',
                  sectionId: 'rule-72',
                  sectionTitle: '72 法则与实验',
                  summary: '追加第二批章节',
                  changeKind: 'inserted',
                },
              }),
              sseChunk('10-0', { type: 'lab_generated', lab: readyLab }),
              sseChunk('11-0', {
                type: 'lesson_change_card',
                card: {
                  cardId: 'card-lab-1',
                  targetType: 'lab',
                  sectionId: 'rule-72',
                  labId: LAB_ID,
                  summary: '交互式课件「复利增长交互曲线」已就绪',
                  changeKind: 'created',
                },
              }),
              sseChunk('12-0', {
                type: 'text_delta',
                delta: '第二批章节与配套交互实验已保存。',
              }),
              sseChunk('13-0', {
                type: 'turn_completed',
                turnId: TURN_ID,
                text: '第二批章节与配套交互实验已保存。',
                thinking: '',
                labId: LAB_ID,
              }),
            ].join('');
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Turn-Id': TURN_ID },
        body,
      });
    });

    await page.goto('/app');
    await expect(page.getByTestId(`session-item-${SESSION_ID}`)).toBeVisible({ timeout: 15_000 });

    // First saved batch is readable in full; the second chapter is not present yet
    await page.getByTestId('chat-input').fill('先写第一批章节');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('lesson-title')).toHaveText('复利与 72 法则');
    await expect(page.getByTestId('lesson-section-intuition')).toContainText(
      '本金按复利滚存时终值',
    );
    await expect(page.getByTestId('lesson-section-rule-72')).toHaveCount(0);
    await expect(page.getByTestId('lesson-citations-list')).toContainText('Rule of 72 Guide');

    // Second saved batch keeps the first chapter and citation, appended in order
    await page.getByTestId('chat-input').fill('继续写第二批章节');
    await page.getByTestId('chat-send-btn').click();
    await expect.poll(() => turnRequests).toBe(2);
    await expect(page.getByTestId('lesson-section-intuition')).toContainText(
      '本金按复利滚存时终值',
    );
    await expect(page.getByTestId('lesson-section-rule-72')).toContainText('翻倍时间近似满足');
    await expect(page.getByTestId('lesson-citations-list')).toContainText('Rule of 72 Guide');
    const sectionIds = await page
      .locator('[data-testid="living-textbook-reader"] section[data-section-id]')
      .evaluateAll((sections) =>
        sections.map((section) => section.getAttribute('data-section-id')),
      );
    expect(sectionIds).toEqual(['intuition', 'rule-72']);

    // Change card jumps & highlights target section
    await page.getByTestId('lesson-change-card-card-lesson-second').click();
    await expect(page.getByTestId('lesson-section-rule-72')).toHaveAttribute(
      'data-highlighted',
      'true',
    );

    // Clicking lab change card opens immersive lab iframe with back-to-section breadcrumb
    await page.getByTestId('lesson-change-card-card-lab-1').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#ready-lab-heading')).toHaveText('复利实验已就绪');
    await expect(page.getByTestId('back-to-section-btn')).toContainText('返回 §2 章节');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('keeps only the saved first batch when the second batch is cancelled or fails before save', async ({
    page,
  }) => {
    await installE2eApiFixture(page, {
      modelConfig: { provider: 'deepseek', model: 'deepseek-reasoner' },
    });
    const firstLesson = makeFirstBatchLesson();
    await installCommonRoutes(page, firstLesson);

    let turnRequests = 0;
    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      turnRequests += 1;
      const terminal =
        turnRequests === 1
          ? sseChunk('4-0', {
              type: 'turn_aborted',
              turnId: TURN_ID,
              partialText: '第二批章节尚未保存。',
            })
          : sseChunk('4-0', {
              type: 'error',
              code: 'MODEL_STREAM_ERROR',
              message: '第二批写入失败',
            });
      const body = [
        sseChunk('1-0', {
          type: 'turn_started',
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          userTurnId: USER_TURN_ID,
        }),
        sseChunk('2-0', {
          type: 'tool_start',
          toolCallId: 'tc-batch-2',
          toolName: 'patch_living_textbook',
          label: '正在局部修订活教材...',
        }),
        terminal,
      ].join('');
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Turn-Id': TURN_ID },
        body,
      });
    });

    await page.goto('/app');
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('lesson-section-intuition')).toContainText(
      '本金按复利滚存时终值',
    );

    // Cancelled second batch: unsaved chapter never appears
    await page.getByTestId('chat-input').fill('继续写第二批章节');
    await page.getByTestId('chat-send-btn').click();
    await expect.poll(() => turnRequests).toBe(1);
    await expect(page.getByTestId('lesson-section-intuition')).toContainText(
      '本金按复利滚存时终值',
    );
    await expect(page.getByTestId('lesson-section-rule-72')).toHaveCount(0);

    // Failed second batch: unsaved chapter still never appears
    await page.getByTestId('chat-input').fill('再试一次第二批');
    await page.getByTestId('chat-send-btn').click();
    await expect.poll(() => turnRequests).toBe(2);
    await expect(page.getByTestId('lesson-section-intuition')).toContainText(
      '本金按复利滚存时终值',
    );
    await expect(page.getByTestId('lesson-section-rule-72')).toHaveCount(0);

    // Reload restores the saved first batch and still hides the unsaved chapter
    await page.reload();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('lesson-section-intuition')).toContainText(
      '本金按复利滚存时终值',
    );
    await expect(page.getByTestId('lesson-section-rule-72')).toHaveCount(0);
  });
});
