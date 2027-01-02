import { expect, test, type Page } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

const SESSION_ID = '66661111-1111-4111-8111-111111111111';
const LAB_ONE_ID = '66662222-2222-4222-8222-222222222222';
const LAB_TWO_ID = '66663333-3333-4333-8333-333333333333';
const LINE_ONLY_LAB_ID = '66667777-7777-4777-8777-777777777777';
const CLEAN_LAB_ID = '66668888-8888-4888-8888-888888888888';
const TURN_ID = '66664444-4444-4444-8444-444444444444';
const USER_TURN_ID = '66665555-5555-4555-8555-555555555555';
const NOW = '2026-12-31T00:00:00.000Z';

const CRASHING_LAB_ONE_HTML = `<!DOCTYPE html>
<html>
<body style="padding: 16px;">
  <div id="lab-one">Broken Lab v1</div>
  <button id="still-works-btn" onclick="document.getElementById('lab-one').textContent='Lab one still interactive'">still works</button>
  <button id="reject-btn" onclick="Promise.reject(new Error('slider update failed'))">trigger rejection</button>
  <script>
    setTimeout(function () {
      throw new Error('renderCanvasGrid is not defined');
    }, 30);
  </script>
</body>
</html>`;

const PLAIN_REJECTION_LAB_TWO_HTML = `<!DOCTYPE html>
<html>
<body style="padding: 16px;">
  <div id="lab-two">Plain rejection lab</div>
  <script>
    setTimeout(function () {
      Promise.reject('plain string rejection');
    }, 30);
  </script>
</body>
</html>`;

const LINE_ONLY_ERROR_LAB_HTML = `<!DOCTYPE html>
<html>
<body style="padding: 16px;">
  <div id="line-only-lab">Line only error lab</div>
  <script>
    setTimeout(function () {
      throw 'line only failure';
    }, 30);
  </script>
</body>
</html>`;

const CLEAN_LAB_HTML = `<!DOCTYPE html>
<html>
<body style="padding: 16px;">
  <div id="clean-lab">Clean lab ready</div>
</body>
</html>`;

const FIXED_LAB_ONE_HTML = `<!DOCTYPE html>
<html>
<body style="padding: 16px;">
  <div id="lab-one-fixed">Fixed Lab one v2 Ready</div>
  <script>window.__fixed = true;</script>
</body>
</html>`;

function makeLab(id: string, title: string, html: string, updatedAt = NOW) {
  return {
    id,
    sessionId: SESSION_ID,
    turnId: null,
    title,
    sectionId: 'lab',
    objective: '验证运行时诊断',
    prompt: 'runtime error test',
    html,
    snapshot: null,
    repairCount: 0,
    maxRepairs: 2,
    status: 'ready',
    lastError: null,
    createdAt: NOW,
    updatedAt,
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

async function installClipboardCapture(page: Page) {
  await page.addInitScript(() => {
    type ClipboardWindow = Window & { copiedDiagnostics?: string[] };
    const clipboardWindow = window as ClipboardWindow;
    clipboardWindow.copiedDiagnostics = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          clipboardWindow.copiedDiagnostics?.push(text);
        },
      },
    });
  });
}

async function readCopiedTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    type ClipboardWindow = Window & { copiedDiagnostics?: string[] };
    return (window as ClipboardWindow).copiedDiagnostics ?? [];
  });
}

async function setupSessionRoutes(page: Page, labs: ReturnType<typeof makeLab>[]) {
  const session = {
    id: SESSION_ID,
    title: '运行时诊断验证会话',
    activeLabId: labs[0]!.id,
    modelProvider: 'openai',
    modelName: 'gpt-4.1',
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
        services: { postgres: { ok: true, latencyMs: 2 }, redis: { ok: true, latencyMs: 1 } },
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
      body: JSON.stringify({ session, lesson: null, turns: [], labs }),
    });
  });
}

test.describe('Lab runtime diagnostics beside the sandbox', () => {
  test('shows load and rejection errors per lab, copies diagnostics, and never auto-sends or auto-heals', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page, { modelConfig: { provider: 'openai', model: 'gpt-4.1' } });
    await installClipboardCapture(page);
    const sessions = [
      makeLab(LAB_ONE_ID, '会抛错的实验课件', CRASHING_LAB_ONE_HTML),
      makeLab(LAB_TWO_ID, '无堆栈报错课件', PLAIN_REJECTION_LAB_TWO_HTML),
      makeLab(LINE_ONLY_LAB_ID, '只有行号没有堆栈课件', LINE_ONLY_ERROR_LAB_HTML),
      makeLab(CLEAN_LAB_ID, '正常可用的课件', CLEAN_LAB_HTML),
    ];
    await setupSessionRoutes(page, sessions);

    const autoRequests: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (
        request.method() !== 'GET' &&
        (url.includes('/turns') ||
          url.includes('/heal') ||
          url.includes('/regenerate') ||
          url.includes('/snapshot'))
      ) {
        autoRequests.push(`${request.method()} ${url}`);
      }
    });

    await page.goto('/app');

    const firstCard = page.getByTestId('lab-runtime-error-card');
    await expect(firstCard).toBeVisible({ timeout: 15_000 });
    await expect(firstCard).toHaveAttribute('data-lab-id', LAB_ONE_ID);
    await expect(page.getByTestId('lab-runtime-error-title')).toHaveText('会抛错的实验课件');
    await expect(page.getByTestId('lab-runtime-error-message')).toContainText(
      'renderCanvasGrid is not defined',
    );
    await expect(page.getByTestId('lab-runtime-error-location')).toBeVisible();
    const stack = page.getByTestId('lab-runtime-error-stack');
    await expect(stack).toBeVisible();
    await expect(stack).not.toHaveAttribute('open', '');
    await stack.locator('summary').click();
    await expect(stack).toHaveAttribute('open', '');

    // Diagnostic text is real DOM-selectable, not just styled for copying
    await page.getByTestId('lab-runtime-error-message').selectText();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain(
      'renderCanvasGrid is not defined',
    );
    await stack.locator('pre').selectText();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain(
      'renderCanvasGrid is not defined',
    );

    // Clipboard copy contains title, message, location and stack
    await page.getByTestId('lab-runtime-error-copy-btn').click();
    await expect(page.getByTestId('lab-runtime-error-copy-status')).toContainText('已复制');
    const copied = await readCopiedTexts(page);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toContain('会抛错的实验课件');
    expect(copied[0]).toContain('renderCanvasGrid is not defined');
    expect(copied[0]).toMatch(/位置：第 \d+ 行/);
    expect(copied[0]).toContain('堆栈：');

    // Local operations did not start a model turn, heal request, or lab write
    expect(autoRequests).toEqual([]);

    // The rest of the lab and the tutor input remain usable
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await frame.locator('#still-works-btn').click();
    await expect(frame.locator('#lab-one')).toHaveText('Lab one still interactive');
    await expect(page.getByTestId('chat-input')).toBeEnabled();

    // A later unhandled Promise rejection replaces the latest diagnostic for this lab
    await frame.locator('#reject-btn').click();
    await expect(page.getByTestId('lab-runtime-error-message')).toContainText(
      'slider update failed',
    );
    await expect(page.getByTestId('lab-runtime-error-location')).toHaveCount(0);
    await expect(page.getByTestId('lab-runtime-error-stack')).toBeVisible();
    expect(autoRequests).toEqual([]);

    // Switching to another lab shows that lab's own diagnostic
    await page.getByTestId(`history-lab-btn-${LAB_TWO_ID}`).click();
    await expect(page.getByTestId('lab-runtime-error-title')).toHaveText('无堆栈报错课件');
    await expect(page.getByTestId('lab-runtime-error-message')).toContainText(
      'plain string rejection',
    );
    await expect(page.getByTestId('lab-runtime-error-location')).toHaveCount(0);
    await expect(page.getByTestId('lab-runtime-error-stack')).toHaveCount(0);

    // Missing location/stack still copies what is known
    await page.getByTestId('lab-runtime-error-copy-btn').click();
    const copiedWithoutStack = await readCopiedTexts(page);
    const latestCopy = copiedWithoutStack.at(-1) ?? '';
    expect(latestCopy).toContain('无堆栈报错课件');
    expect(latestCopy).toContain('plain string rejection');
    expect(latestCopy).not.toContain('堆栈：');
    expect(latestCopy).not.toContain('位置：');

    // Clipboard unavailable degrades to manually selectable text
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    });
    await page.getByTestId('lab-runtime-error-copy-btn').click();
    await expect(page.getByTestId('lab-runtime-error-copy-status')).toContainText(
      '剪贴板不可用，请手动选择上方文本复制',
    );
    await expect(page.getByTestId('lab-runtime-error-message')).toHaveCSS('user-select', 'text');

    // Restore the clipboard capture shim for the following copy assertions
    await page.evaluate(() => {
      type ClipboardWindow = Window & { copiedDiagnostics?: string[] };
      const clipboardWindow = window as ClipboardWindow;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            clipboardWindow.copiedDiagnostics?.push(text);
          },
        },
      });
    });

    // Line/column present but stack absent still shows and copies known metadata only
    await page.getByTestId(`history-lab-btn-${LINE_ONLY_LAB_ID}`).click();
    await expect(page.getByTestId('lab-runtime-error-title')).toHaveText('只有行号没有堆栈课件');
    await expect(page.getByTestId('lab-runtime-error-location')).toBeVisible();
    await expect(page.getByTestId('lab-runtime-error-stack')).toHaveCount(0);
    await page.getByTestId('lab-runtime-error-copy-btn').click();
    const lineOnlyCopy = (await readCopiedTexts(page)).at(-1) ?? '';
    expect(lineOnlyCopy).toContain('只有行号没有堆栈课件');
    expect(lineOnlyCopy).toMatch(/位置：第 \d+ 行/);
    expect(lineOnlyCopy).not.toContain('堆栈：');

    // A diagnostic-less lab shows no card from another lab
    await page.getByTestId(`history-lab-btn-${CLEAN_LAB_ID}`).click();
    await expect(
      page.frameLocator('[data-testid="sandbox-iframe"]').locator('#clean-lab'),
    ).toHaveText('Clean lab ready');
    await expect(page.getByTestId('lab-runtime-error-card')).toHaveCount(0);

    // Switching back shows the first lab's latest diagnostic, not the second lab's
    await page.getByTestId(`history-lab-btn-${LAB_ONE_ID}`).click();
    await expect(page.getByTestId('lab-runtime-error-title')).toHaveText('会抛错的实验课件');
    await expect(page.getByTestId('lab-runtime-error-message')).toContainText(
      'slider update failed',
    );
    expect(autoRequests).toEqual([]);

    const unexpectedPageErrors = pageErrors.filter(
      (msg) =>
        !msg.includes('renderCanvasGrid is not defined') &&
        !msg.includes('slider update failed') &&
        !msg.includes('plain string rejection') &&
        !msg.includes('line only failure'),
    );
    expect(unexpectedPageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('waits for the learner to paste and send, then clears the old diagnostic when the updated lab arrives', async ({
    page,
  }) => {
    await installE2eApiFixture(page, { modelConfig: { provider: 'openai', model: 'gpt-4.1' } });
    await installClipboardCapture(page);
    const labOne = makeLab(LAB_ONE_ID, '会抛错的实验课件', CRASHING_LAB_ONE_HTML);
    await setupSessionRoutes(page, [labOne]);

    let turnRequests = 0;
    let lastRequestBody = '';
    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      turnRequests += 1;
      lastRequestBody = JSON.stringify(route.request().postDataJSON());
      const updatedLab = makeLab(
        LAB_ONE_ID,
        '会抛错的实验课件',
        FIXED_LAB_ONE_HTML,
        '2026-12-31T00:00:05.000Z',
      );
      const body = [
        sseChunk('1-0', {
          type: 'turn_started',
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          userTurnId: USER_TURN_ID,
        }),
        sseChunk('2-0', {
          type: 'lab_updated',
          lab: updatedLab,
          summary: '修复 canvas 渲染函数',
        }),
        sseChunk('3-0', {
          type: 'text_delta',
          delta: '已修复课件运行时错误。',
        }),
        sseChunk('4-0', {
          type: 'turn_completed',
          turnId: TURN_ID,
          text: '已修复课件运行时错误。',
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

    await expect(page.getByTestId('lab-runtime-error-card')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('lab-runtime-error-message')).toContainText(
      'renderCanvasGrid is not defined',
    );

    // Nothing has been sent merely because the error appeared
    expect(turnRequests).toBe(0);

    // The learner copies the diagnostic, pastes it, adds steps, and only then sends
    await page.getByTestId('lab-runtime-error-copy-btn').click();
    const copiedDiagnostic = (await readCopiedTexts(page)).at(-1) ?? '';
    expect(copiedDiagnostic).toContain('renderCanvasGrid is not defined');
    expect(turnRequests).toBe(0);
    await page
      .getByTestId('chat-input')
      .fill(`${copiedDiagnostic}\n复现步骤：打开课件等待加载\n预期结果：应显示网格`);
    expect(turnRequests).toBe(0);
    await page.getByTestId('chat-send-btn').click();

    await expect.poll(() => turnRequests).toBe(1);
    expect(lastRequestBody).toContain('会抛错的实验课件');
    expect(lastRequestBody).toContain('renderCanvasGrid is not defined');
    expect(lastRequestBody).toContain('复现步骤');

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#lab-one-fixed')).toHaveText('Fixed Lab one v2 Ready');
    await expect(page.getByTestId('lab-runtime-error-card')).toHaveCount(0);
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
  });
});
