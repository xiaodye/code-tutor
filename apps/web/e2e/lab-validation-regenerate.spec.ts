import { expect, test, type Page } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

const SESSION_ID = '77771111-1111-4111-8111-111111111111';
const LESSON_ID = '77772222-2222-4222-8222-222222222222';
const LAB_ID = '77773333-3333-4333-8333-333333333333';
const LAB_ONE_ID = '77774444-4444-4444-8444-444444444444';
const LAB_TWO_ID = '77775555-5555-4555-8555-555555555555';
const TURN_ID = '77776666-6666-4666-8666-666666666666';
const USER_TURN_ID = '77777777-7777-4777-8777-777777777777';
const NOW = '2026-12-31T00:00:00.000Z';

function makeLab(overrides: Record<string, unknown> = {}) {
  return {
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
    lastError: '第 1 个内联 <script> 存在 JavaScript 语法错误',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeLesson(sectionIds: string[]) {
  return {
    id: LESSON_ID,
    sessionId: SESSION_ID,
    title: '快速排序分区直觉',
    discipline: '算法与数据结构',
    status: 'ready',
    updatedAt: NOW,
    sections: sectionIds.map((sectionId, index) => ({
      sectionId,
      title: sectionId === 'partition' ? '双指针分区' : `章节 ${index + 1}`,
      level: 2,
      markdown: '通过双指针维护小于基准与大于基准的区间不变量。',
    })),
    citations: [],
  };
}

function sseChunk(id: string, payload: unknown): string {
  return `id: ${id}\nevent: ${(payload as { type: string }).type}\ndata: ${JSON.stringify({
    id,
    turnId: TURN_ID,
    sessionId: SESSION_ID,
    timestamp: NOW,
    payload,
  })}\n\n`;
}

async function installSessionRoutes(
  page: Page,
  input: {
    title: string;
    lesson: ReturnType<typeof makeLesson> | null;
    labs: ReturnType<typeof makeLab>[];
    activeLabId: string;
  },
) {
  const session = {
    id: SESSION_ID,
    title: input.title,
    activeLabId: input.activeLabId,
    modelProvider: 'deepseek',
    modelName: 'deepseek-chat',
    createdAt: NOW,
    updatedAt: NOW,
  };

  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: NOW,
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
      body: JSON.stringify({
        session,
        lesson: input.lesson,
        turns: [],
        labs: input.labs,
      }),
    });
  });
}

test.describe('Issue 04: Workbench regenerate through the main agent', () => {
  test('turns a failed lab regenerate click into an explicit tutor turn and opens the validated replacement at the same entry', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    let turnCalls = 0;
    let regenerateEndpointCalls = 0;
    let requestBody: Record<string, unknown> | null = null;
    await installE2eApiFixture(page, {
      modelConfig: { provider: 'deepseek', model: 'deepseek-chat' },
    });

    const failedLab = makeLab();
    const readyLab = makeLab({
      status: 'ready',
      html: '<!DOCTYPE html><html><body><h1 id="regen-ok-heading">快排交互式课件已重新生成就绪</h1></body></html>',
      lastError: null,
      updatedAt: '2026-12-31T00:00:05.000Z',
    });
    await installSessionRoutes(page, {
      title: '快速排序交互式课件',
      lesson: makeLesson(['partition']),
      labs: [failedLab],
      activeLabId: LAB_ID,
    });

    await page.route('**/api/labs/*/regenerate', async (route) => {
      regenerateEndpointCalls += 1;
      await route.fulfill({ status: 500, body: 'unexpected regenerate endpoint' });
    });

    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      turnCalls += 1;
      requestBody = route.request().postDataJSON() as Record<string, unknown>;
      const body = [
        sseChunk('1-0', {
          type: 'turn_started',
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          userTurnId: USER_TURN_ID,
        }),
        sseChunk('2-0', {
          type: 'lab_updated',
          lab: readyLab,
          summary: '已重新生成课件',
        }),
        sseChunk('3-0', {
          type: 'text_delta',
          delta: '已重新生成并通过校验。',
        }),
        sseChunk('4-0', {
          type: 'turn_completed',
          turnId: TURN_ID,
          text: '已重新生成并通过校验。',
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

    // Failed lab guard in both reading and lab stage
    await expect(page.getByTestId(`lab-anchor-card-${LAB_ID}`)).toHaveAttribute(
      'data-lab-status',
      'failed',
    );
    await expect(page.getByTestId(`lab-card-error-${LAB_ID}`)).toContainText('JavaScript 语法错误');
    await expect(page.getByTestId(`lab-card-regenerate-${LAB_ID}`)).toBeVisible();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(0);

    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('lab-generation-failed-view')).toBeVisible();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(0);

    // Clicking regenerate starts an explicit tutor turn aimed at this lab
    await page.getByTestId('lab-regenerate-btn').click();
    await expect.poll(() => turnCalls).toBe(1);
    const capturedBody = requestBody as Record<string, unknown> | null;
    expect(capturedBody?.labId).toBe(LAB_ID);
    const message = String(capturedBody?.message ?? '');
    expect(message).toContain('重新生成');
    expect(message).toContain(`目标课件 ID：${LAB_ID}`);
    expect(regenerateEndpointCalls).toBe(0);

    // The validated lab_updated event renders at the same lab entry
    await expect(page.getByTestId('lab-generation-failed-view')).toHaveCount(0);
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#regen-ok-heading')).toHaveText('快排交互式课件已重新生成就绪');

    await page.getByTestId('stage-mode-reading').click();
    await expect(page.getByTestId(`lab-anchor-card-${LAB_ID}`)).toHaveAttribute(
      'data-lab-status',
      'ready',
    );
    await page.getByTestId(`lab-card-open-${LAB_ID}`).click();
    await expect(frame.locator('#regen-ok-heading')).toHaveText('快排交互式课件已重新生成就绪');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('targets the clicked lab in a two-lab session and keeps the usable version while waiting', async ({
    page,
  }) => {
    await installE2eApiFixture(page, {
      modelConfig: { provider: 'deepseek', model: 'deepseek-chat' },
    });

    const labOne = makeLab({
      id: LAB_ONE_ID,
      title: '第一份课件',
      sectionId: 'partition',
      status: 'ready',
      lastError: null,
      html: '<!DOCTYPE html><html><body><h1 id="lab1-heading">第一份课件旧版</h1></body></html>',
    });
    const labTwo = makeLab({
      id: LAB_TWO_ID,
      title: '第二份课件',
      sectionId: 'quiz-check',
      status: 'ready',
      lastError: null,
      objective: '第二份课件的教学目标',
      prompt: 'second lab requirements',
      html: '<!DOCTYPE html><html><body><h1 id="lab2-old">第二份课件旧版</h1></body></html>',
    });
    const labTwoUpdated = makeLab({
      ...labTwo,
      html: '<!DOCTYPE html><html><body><h1 id="lab2-new">第二份课件新版</h1></body></html>',
      updatedAt: '2026-12-31T00:00:05.000Z',
    });
    await installSessionRoutes(page, {
      title: '两份课件',
      lesson: makeLesson(['partition', 'quiz-check']),
      labs: [labOne, labTwo],
      activeLabId: LAB_ONE_ID,
    });

    let requestedBody: Record<string, unknown> | null = null;
    let releaseTurn: (() => void) | undefined;
    const turnGate = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      requestedBody = route.request().postDataJSON() as Record<string, unknown>;
      await turnGate;
      const body = [
        sseChunk('1-0', {
          type: 'turn_started',
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          userTurnId: USER_TURN_ID,
        }),
        sseChunk('2-0', {
          type: 'lab_updated',
          lab: labTwoUpdated,
          summary: '重做第二份课件',
        }),
        sseChunk('3-0', {
          type: 'turn_completed',
          turnId: TURN_ID,
          text: '第二份课件已重做。',
          thinking: '',
          labId: LAB_TWO_ID,
        }),
      ].join('');
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Turn-Id': TURN_ID },
        body,
      });
    });

    await page.goto('/app');
    await expect(page.getByTestId(`lab-anchor-card-${LAB_TWO_ID}`)).toBeVisible();

    await page.getByTestId(`lab-card-regenerate-${LAB_TWO_ID}`).click();
    await expect.poll(() => requestedBody).not.toBeNull();
    const capturedBody = requestedBody as Record<string, unknown> | null;
    expect(capturedBody?.labId).toBe(LAB_TWO_ID);
    const message = String(capturedBody?.message ?? '');
    expect(message).toContain('第二份课件');
    expect(message).toContain(`目标课件 ID：${LAB_TWO_ID}`);
    expect(JSON.stringify(capturedBody)).not.toContain(LAB_ONE_ID);

    // Waiting for the turn: the existing lab is still rendered and usable
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#lab2-old')).toHaveText('第二份课件旧版');

    // While the redo turn is streaming, other regenerate triggers are disabled (single-turn guard)
    await page.getByTestId(`history-lab-btn-${LAB_ONE_ID}`).click();
    await expect(frame.locator('#lab1-heading')).toHaveText('第一份课件旧版');
    await expect(page.getByTestId('lab-regenerate-active-btn')).toBeDisabled();
    await page.getByTestId(`history-lab-btn-${LAB_TWO_ID}`).click();
    await expect(frame.locator('#lab2-old')).toHaveText('第二份课件旧版');

    releaseTurn?.();
    await expect(frame.locator('#lab2-new')).toHaveText('第二份课件新版');

    // The unselected lab is untouched and no duplicate lab was inserted
    await page.getByTestId(`history-lab-btn-${LAB_ONE_ID}`).click();
    await expect(frame.locator('#lab1-heading')).toHaveText('第一份课件旧版');
    await expect(page.locator('[data-testid^="history-lab-btn-"]')).toHaveCount(2);
  });

  test('keeps the previous version when a regenerate turn fails validation', async ({ page }) => {
    await installE2eApiFixture(page, {
      modelConfig: { provider: 'deepseek', model: 'deepseek-chat' },
    });
    const lab = makeLab({
      id: LAB_ONE_ID,
      title: '保留旧版课件',
      status: 'ready',
      lastError: null,
      html: '<!DOCTYPE html><html><body><h1 id="old-version">旧版仍可用</h1></body></html>',
    });
    await installSessionRoutes(page, {
      title: '重做失败保留旧版',
      lesson: makeLesson(['partition']),
      labs: [lab],
      activeLabId: LAB_ONE_ID,
    });

    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      const body = [
        sseChunk('1-0', {
          type: 'turn_started',
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          userTurnId: USER_TURN_ID,
        }),
        sseChunk('2-0', {
          type: 'tool_end',
          toolCallId: 'tc-regenerate',
          toolName: 'update_interactive_lab',
          summary: '课件修订校验未通过',
          isError: true,
        }),
        sseChunk('3-0', {
          type: 'text_delta',
          delta: '重做候选未通过校验，旧版仍可使用。',
        }),
        sseChunk('4-0', {
          type: 'turn_completed',
          turnId: TURN_ID,
          text: '重做候选未通过校验，旧版仍可使用。',
          thinking: '',
          labId: LAB_ONE_ID,
        }),
      ].join('');
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Turn-Id': TURN_ID },
        body,
      });
    });

    await page.goto('/app');
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await page.getByTestId(`lab-card-regenerate-${LAB_ONE_ID}`).click();
    await expect(frame.locator('#old-version')).toHaveText('旧版仍可用');
    await expect(page.getByTestId('lab-runtime-error-card')).toHaveCount(0);
    await expect(page.locator('[data-testid^="history-lab-btn-"]')).toHaveCount(1);
    const regenerateButton = page.getByTestId('lab-regenerate-active-btn');
    await expect(regenerateButton).toBeEnabled();
  });
});
