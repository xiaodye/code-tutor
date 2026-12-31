import { expect, test } from '@playwright/test';

const SESSION_ID = '88881111-1111-4111-8111-111111111111';
const LAB_DARK_HARDCODED_ID = '88882222-2222-4222-8222-222222222222';
const LAB_WHITE_HARDCODED_ID = '88883333-3333-4333-8333-333333333333';

const HARDCODED_BLACK_AND_GRADIENT_LAB = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <style>
    html, body {
      background: linear-gradient(135deg, #000000, #7c3aed);
      background-color: #000000;
      color: #ffffff;
    }
  </style>
</head>
<body style="background: #000000; color: #ffffff;">
  <div class="ct-app">
    <div class="ct-toolbar" id="kit-toolbar">
      <button id="kit-primary-btn" class="ct-btn ct-btn-primary">开始步进</button>
      <button id="kit-bare-btn">重置</button>
      <span id="kit-badge" class="ct-badge ct-badge-accent">Theme Ready</span>
    </div>
    <div class="ct-card" id="kit-card">
      <canvas id="viz-canvas" width="240" height="80"></canvas>
      <div id="canvas-theme-token">init</div>
    </div>
  </div>
  <script>
    function drawCanvas() {
      var styles = getComputedStyle(document.documentElement);
      var accent = styles.getPropertyValue('--ct-accent').trim();
      var canvas = document.getElementById('viz-canvas');
      var ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = accent;
      ctx.fillRect(10, 10, 120, 40);
      document.getElementById('canvas-theme-token').textContent = window.TutorBridge.getTheme() + ':' + accent;
    }
    drawCanvas();
    window.TutorBridge.onThemeChange(function () {
      drawCanvas();
    });
  </script>
</body>
</html>`;

const HARDCODED_WHITE_LAB = `<!DOCTYPE html>
<html>
<head>
  <style>
    body { background: #ffffff; color: #000000; }
  </style>
</head>
<body>
  <div class="ct-app">
    <div class="ct-card" id="white-override-card">Hardcoded white source</div>
  </div>
</body>
</html>`;

test.describe('Issue 05: Sandbox Design Kit & trailing theme guardrail', () => {
  test('overrides hardcoded black/white/gradient body backgrounds with host theme tokens, keeps Design Kit controls matched, and live-syncs Canvas via onThemeChange', async ({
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
      title: '沙箱视觉兜底验证',
      activeLabId: LAB_DARK_HARDCODED_ID,
      modelProvider: 'deepseek',
      modelName: 'deepseek-chat',
      createdAt: now,
      updatedAt: now,
    };

    const labs = [
      {
        id: LAB_DARK_HARDCODED_ID,
        sessionId: SESSION_ID,
        turnId: null,
        title: '硬编码纯黑与渐变背景课件',
        sectionId: 'lab',
        objective: '验证尾部护栏与 Design Kit',
        prompt: 'hardcoded black lab',
        html: HARDCODED_BLACK_AND_GRADIENT_LAB,
        snapshot: null,
        repairCount: 0,
        maxRepairs: 2,
        status: 'ready',
        lastError: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: LAB_WHITE_HARDCODED_ID,
        sessionId: SESSION_ID,
        turnId: null,
        title: '硬编码纯白背景课件',
        sectionId: 'lab',
        objective: '验证深色模式下纯白底色被护栏纠正',
        prompt: 'hardcoded white lab',
        html: HARDCODED_WHITE_LAB,
        snapshot: null,
        repairCount: 0,
        maxRepairs: 2,
        status: 'ready',
        lastError: null,
        createdAt: now,
        updatedAt: now,
      },
    ];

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
            searxng: { ok: true, latencyMs: 9 },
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
        body: JSON.stringify({ session, lesson: null, turns: [], labs }),
      });
    });

    await page.addInitScript(() => {
      if (window.self === window.top) {
        window.localStorage.setItem(
          'codetutor.modelConfig',
          JSON.stringify({ provider: 'deepseek', model: 'deepseek-chat', apiKey: 'sk-kit-test' }),
        );
      }
    });

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#kit-card')).toBeVisible();

    // 1. Dark theme: trailing guardrail overrides hardcoded #000 + gradient to host --ct-canvas-bg (#131417)
    const darkBodyStyle = await frame.locator('body').evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, bgImg: s.backgroundImage, color: s.color };
    });
    expect(darkBodyStyle.bg).toBe('rgb(19, 20, 23)');
    expect(darkBodyStyle.bgImg).toBe('none');
    expect(darkBodyStyle.color).toBe('rgb(237, 237, 239)');

    // Design Kit card & primary button match host dark tokens & 8px radius
    const darkKitStyles = await frame.locator('#kit-card').evaluate(() => {
      const card = getComputedStyle(document.getElementById('kit-card')!);
      const primaryBtn = getComputedStyle(document.getElementById('kit-primary-btn')!);
      const bareBtn = getComputedStyle(document.getElementById('kit-bare-btn')!);
      return {
        cardBg: card.backgroundColor,
        primaryBg: primaryBtn.backgroundColor,
        primaryRadius: Number.parseFloat(primaryBtn.borderTopLeftRadius),
        bareBg: bareBtn.backgroundColor,
      };
    });
    expect(darkKitStyles.cardBg).toBe('rgb(23, 24, 27)');
    expect(darkKitStyles.primaryBg).toBe('rgb(59, 102, 223)');
    expect(darkKitStyles.primaryRadius).toBe(8);
    expect(darkKitStyles.bareBg).toBe('rgb(31, 33, 38)');
    await expect(frame.locator('#canvas-theme-token')).toHaveText('dark:#3b66df');

    // 2. Toggle to light theme -> guardrail & Design Kit & Canvas onThemeChange all update live without reload
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();

    await expect(frame.locator('#canvas-theme-token')).toHaveText('light:#2b59c3');
    const lightStyles = await frame.locator('body').evaluate(() => {
      const body = getComputedStyle(document.body);
      const card = getComputedStyle(document.getElementById('kit-card')!);
      const primaryBtn = getComputedStyle(document.getElementById('kit-primary-btn')!);
      return {
        bodyBg: body.backgroundColor,
        bodyColor: body.color,
        cardBg: card.backgroundColor,
        primaryBg: primaryBtn.backgroundColor,
      };
    });
    expect(lightStyles.bodyBg).toBe('rgb(250, 250, 248)');
    expect(lightStyles.bodyColor).toBe('rgb(23, 23, 23)');
    expect(lightStyles.cardBg).toBe('rgb(255, 255, 255)');
    expect(lightStyles.primaryBg).toBe('rgb(43, 89, 195)');

    // 3. Switch back to dark theme and open the hardcoded #ffffff lab -> guardrail still locks dark canvas!
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-dark').click();
    await page.getByTestId('close-settings-btn').click();

    await page.getByTestId(`history-lab-btn-${LAB_WHITE_HARDCODED_ID}`).click();
    await expect(frame.locator('#white-override-card')).toBeVisible();
    const guardedWhiteBg = await frame
      .locator('body')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(guardedWhiteBg).toBe('rgb(19, 20, 23)');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
