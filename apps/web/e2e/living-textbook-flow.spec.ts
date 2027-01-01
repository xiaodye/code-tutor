import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

const SESSION_ID = 'aaaa1111-1111-4111-8111-111111111111';
const TURN_ID = 'bbbb2222-2222-4222-8222-222222222222';
const USER_TURN_ID = 'cccc3333-3333-4333-8333-333333333333';
const LAB_ID = 'dddd4444-4444-4444-8444-444444444444';
const LESSON_ID = 'eeee5555-5555-4555-8555-555555555555';

function sseChunk(id: string, payload: unknown): string {
  return `id: ${id}\nevent: ${(payload as { type: string }).type}\ndata: ${JSON.stringify({
    id,
    turnId: TURN_ID,
    sessionId: SESSION_ID,
    timestamp: new Date().toISOString(),
    payload,
  })}\n\n`;
}

test.describe('Living textbook streaming generation & async lab completion', () => {
  test('streams lesson sections progressively, shows generating skeleton card, upgrades live when lab finishes, and jumps via change card', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page);

    const session = {
      id: SESSION_ID,
      title: '复利与 72 法则',
      activeLabId: null,
      modelProvider: 'deepseek',
      modelName: 'deepseek-reasoner',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const lesson = {
      id: LESSON_ID,
      sessionId: SESSION_ID,
      title: '复利与 72 法则',
      subtitle: '从指数增长直觉到通胀折现',
      discipline: '金融与经济学',
      status: 'ready',
      updatedAt: new Date().toISOString(),
      sections: [
        {
          sectionId: 'intuition',
          title: '指数增长直觉',
          level: 2,
          markdown: '本金按复利滚存时终值 $FV = P(1+r)^t$ [1]。',
        },
        {
          sectionId: 'rule-72',
          title: '72 法则与实验',
          level: 2,
          markdown: '翻倍时间近似满足 $t \\approx 72 / (100r)$ [1]。',
        },
      ],
      citations: [
        {
          index: 1,
          title: 'Rule of 72 Guide',
          url: 'https://example.com/rule-72',
          domain: 'example.com',
        },
      ],
    };

    const placeholderLab = {
      id: LAB_ID,
      sessionId: SESSION_ID,
      turnId: TURN_ID,
      title: '复利增长交互曲线',
      sectionId: 'rule-72',
      objective: '拖动年利率对比单利与复利差异',
      prompt: 'Draw compound curve',
      html: '',
      snapshot: null,
      repairCount: 0,
      maxRepairs: 2,
      status: 'generating',
      lastError: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const readyLab = {
      ...placeholderLab,
      status: 'ready',
      html: '<!doctype html><html><body><h1 id="ready-lab-heading">复利实验已就绪</h1></body></html>',
    };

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
        body: JSON.stringify({ session, turns: [], labs: [] }),
      });
    });

    // Deliver the full progressive SSE sequence cleanly (including skeleton placeholder -> ready)
    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      const body = [
        sseChunk('1-0', {
          type: 'turn_started',
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          userTurnId: USER_TURN_ID,
        }),
        sseChunk('2-0', {
          type: 'lesson_stream_delta',
          delta: { title: lesson.title, discipline: lesson.discipline, status: 'streaming' },
        }),
        sseChunk('3-0', {
          type: 'lesson_stream_delta',
          delta: {
            sectionIndex: 0,
            sectionId: 'intuition',
            sectionTitle: '指数增长直觉',
            markdownDelta: lesson.sections[0]!.markdown,
            status: 'streaming',
          },
        }),
        sseChunk('4-0', {
          type: 'lesson_updated',
          lesson,
          affectedSectionIds: ['intuition', 'rule-72'],
          changeKind: 'created',
          summary: '已生成初版活教材《复利与 72 法则》（2 个章节）',
        }),
        sseChunk('5-0', {
          type: 'lesson_change_card',
          card: {
            cardId: 'card-lesson-1',
            targetType: 'lesson',
            sectionId: 'rule-72',
            sectionTitle: '72 法则与实验',
            summary: '已生成《复利与 72 法则》· 2 节',
            changeKind: 'created',
          },
        }),
        sseChunk('6-0', { type: 'lab_placeholder_created', lab: placeholderLab }),
        sseChunk('7-0', { type: 'lab_generated', lab: readyLab }),
        sseChunk('8-0', {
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
        sseChunk('9-0', {
          type: 'text_delta',
          delta: '我已在右侧整理好活教材并准备好交互实验。',
        }),
        sseChunk('10-0', {
          type: 'turn_completed',
          turnId: TURN_ID,
          text: '我已在右侧整理好活教材并准备好交互实验。',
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

    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-model').click();
    await page.getByTestId('provider-btn-deepseek').click();
    await page.getByTestId('api-key-input').fill('sk-test-lt');
    await page.getByTestId('save-model-settings-btn').click();

    await page.getByTestId('chat-input').fill('帮我理解复利与 72 法则');
    await page.getByTestId('chat-send-btn').click();

    // Living textbook renders cleanly in reading mode with a hidden preloaded iframe
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('lesson-title')).toHaveText('复利与 72 法则');
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    await expect(page.getByTestId('sandbox-iframe')).toBeHidden();
    await expect(page.getByTestId(`lab-anchor-card-${LAB_ID}`)).toHaveAttribute(
      'data-lab-status',
      'ready',
    );
    await expect(page.getByTestId('lesson-citations-list')).toContainText('Rule of 72 Guide');

    // Change card jumps & highlights target section
    await page.getByTestId('lesson-change-card-card-lesson-1').click();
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
});
