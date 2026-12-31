import { expect, test, type Page } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const LAB_ID = '77777777-7777-4777-8777-777777777777';

const THREE_TEST_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; }
  #viewport { position: relative; width: 100%; height: 100%; background: var(--ct-bg); }
  #three-state { position: absolute; left: 8px; top: 8px; z-index: 5; font-size: 11px; color: var(--ct-text); }
  #three-fallback { position: absolute; inset: 24px; z-index: 6; display: none; }
  #three-error { position: absolute; left: 8px; bottom: 8px; z-index: 5; font-size: 11px; color: var(--ct-red); }
</style>
</head>
<body>
  <div id="viewport">
    <div id="three-state">booting</div>
    <div id="three-fallback" class="ct-card">当前浏览器环境不支持 WebGL，3D 视口已降级。</div>
    <div id="three-error"></div>
  </div>
  <script>
    (function () {
      var viewport = document.getElementById('viewport');
      var state = document.getElementById('three-state');
      var fallback = document.getElementById('three-fallback');
      var errorBox = document.getElementById('three-error');
      var bridge = window.TutorBridge;

      if (!bridge || typeof bridge.supportsWebGL !== 'function' || !bridge.supportsWebGL()) {
        fallback.style.display = 'block';
        state.textContent = 'fallback-ready';
        if (bridge) bridge.syncState({ rasterizer: 'unavailable', mode: 'fallback' }, 'webgl_unavailable');
        return;
      }

      try {
        var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(viewport.clientWidth || 480, viewport.clientHeight || 320);
        renderer.domElement.id = 'three-canvas';
        viewport.appendChild(renderer.domElement);

        var labelRenderer = new THREE.CSS2DRenderer();
        labelRenderer.setSize(viewport.clientWidth || 480, viewport.clientHeight || 320);
        labelRenderer.domElement.id = 'three-label-layer';
        labelRenderer.domElement.style.position = 'absolute';
        labelRenderer.domElement.style.inset = '0';
        labelRenderer.domElement.style.pointerEvents = 'none';
        viewport.appendChild(labelRenderer.domElement);

        var scene = new THREE.Scene();
        scene.background = new THREE.Color('#131417');
        var camera = new THREE.PerspectiveCamera(55, 480 / 320, 0.1, 100);
        camera.position.set(0, 0, 4);

        var controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.update();

        var sphere = new THREE.Mesh(
          new THREE.SphereGeometry(1, 24, 16),
          new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.6 })
        );
        scene.add(sphere);
        scene.add(new THREE.AmbientLight(0xffffff, 0.4));
        var light = new THREE.DirectionalLight(0xffffff, 2);
        light.position.set(2, 2, 3);
        scene.add(light);

        var labelElement = document.createElement('span');
        labelElement.id = 'three-axis-label';
        labelElement.textContent = '地轴 23.44°';
        var labelObject = new THREE.CSS2DObject(labelElement);
        labelObject.position.set(0, 1.25, 0);
        sphere.add(labelObject);

        function resize() {
          var width = viewport.clientWidth || 480;
          var height = viewport.clientHeight || 320;
          renderer.setSize(width, height);
          labelRenderer.setSize(width, height);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
        }
        if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(viewport);

        function render() {
          requestAnimationFrame(render);
          controls.update();
          renderer.render(scene, camera);
          labelRenderer.render(scene, camera);
        }
        render();

        document.addEventListener('webglcontextlost', function (event) {
          event.preventDefault();
          fallback.style.display = 'block';
          state.textContent = 'context-lost';
        }, true);

        bridge.onThemeChange(function (theme) {
          scene.background = new THREE.Color(theme === 'light' ? '#eef2f7' : '#131417');
          document.body.dataset.threeTheme = theme;
          bridge.syncState({ theme: theme }, 'theme');
        });

        state.textContent = 'three-ready';
        bridge.syncState({ mode: '3d-ready' }, 'ready');
      } catch (error) {
        errorBox.textContent = 'init-error: ' + (error && error.message ? error.message : String(error));
        state.textContent = 'init-failed';
        throw error;
      }
    })();
  </script>
</body>
</html>`;

/** 注册一个仅含单个 3D 课件的真实会话网络桩，供沙箱运行时 E2E 使用。 */
async function installThreeLabSession(
  page: Page,
  html: string,
  baseURL: string | undefined,
): Promise<{ healCalls: number }> {
  const counters = { healCalls: 0 };

  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (
      url.includes('/api/') ||
      (baseURL !== undefined && url.startsWith(baseURL)) ||
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('about:')
    ) {
      await route.continue();
      return;
    }
    await route.abort();
  });

  await installE2eApiFixture(page, { modelConfig: { provider: 'openai', model: 'gpt-4.1' } });

  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: '2026-12-31T00:00:00.000Z',
        services: { postgres: { ok: true, latencyMs: 2 }, redis: { ok: true, latencyMs: 1 } },
      }),
    });
  });

  await page.route('**/api/sessions', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        sessions: [
          {
            id: SESSION_ID,
            title: '3D 沙箱运行时验证',
            activeLabId: LAB_ID,
            modelProvider: 'openai',
            modelName: 'gpt-4.1',
            createdAt: '2026-12-31T00:00:00.000Z',
            updatedAt: '2026-12-31T00:00:00.000Z',
          },
        ],
      }),
    });
  });

  await page.route(`**/api/sessions/${SESSION_ID}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        session: {
          id: SESSION_ID,
          title: '3D 沙箱运行时验证',
          activeLabId: LAB_ID,
          modelProvider: 'openai',
          modelName: 'gpt-4.1',
          createdAt: '2026-12-31T00:00:00.000Z',
          updatedAt: '2026-12-31T00:00:00.000Z',
        },
        turns: [],
        labs: [
          {
            id: LAB_ID,
            sessionId: SESSION_ID,
            turnId: null,
            title: '3D 沙箱运行时验证课件',
            objective: '验证离线 Three.js 按需注入与 WebGL 降级',
            prompt: '3d sandbox runtime',
            html,
            snapshot: null,
            repairCount: 0,
            maxRepairs: 2,
            status: 'ready',
            lastError: null,
            createdAt: '2026-12-31T00:00:00.000Z',
            updatedAt: '2026-12-31T00:00:00.000Z',
          },
        ],
      }),
    });
  });

  await page.route(`**/api/labs/${LAB_ID}/snapshot`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.route(`**/api/labs/${LAB_ID}/heal`, async (route) => {
    counters.healCalls += 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ healed: false, circuitBroken: false }),
    });
  });

  return counters;
}

test.describe('3D interactive lab sandbox runtime & WebGL fallback', () => {
  test('injects offline Three.js on demand with core, OrbitControls and CSS2D extensions', async ({
    page,
    baseURL,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installThreeLabSession(page, THREE_TEST_LAB_HTML, baseURL);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/app');

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#three-state')).toHaveText('three-ready');

    const capabilities = await frame.locator('#three-state').evaluate(() => {
      const hostWindow = window as unknown as {
        THREE?: Record<string, unknown>;
        TutorBridge?: { supportsWebGL?: () => boolean };
      };
      return {
        hasThree: typeof hostWindow.THREE === 'object',
        supportsWebGL: hostWindow.TutorBridge?.supportsWebGL?.(),
        orbitControls: typeof hostWindow.THREE?.OrbitControls,
        css2dRenderer: typeof hostWindow.THREE?.CSS2DRenderer,
        css2dObject: typeof hostWindow.THREE?.CSS2DObject,
      };
    });
    expect(capabilities).toEqual({
      hasThree: true,
      supportsWebGL: true,
      orbitControls: 'function',
      css2dRenderer: 'function',
      css2dObject: 'function',
    });

    await expect(frame.locator('#three-canvas')).toBeVisible();
    await expect(frame.locator('#three-axis-label')).toHaveText('地轴 23.44°');
    await expect(frame.locator('#three-label-layer')).toBeVisible();
    const threeResources = await frame.locator('#three-state').evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((name) => name.includes('/vendor/three/')),
    );
    expect(threeResources.length).toBeGreaterThanOrEqual(1);
    expect(threeResources.every((url) => /\/vendor\/three\/[^/]+\.js$/.test(url))).toBe(true);

    // 主题热更新应同步到 Three 场景背景且不重载 iframe
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();
    await expect(frame.locator('body')).toHaveAttribute('data-three-theme', 'light');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('does not inject or request Three.js for an ordinary 2D lab', async ({ page, baseURL }) => {
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (
        url.includes('/api/') ||
        (baseURL !== undefined && url.startsWith(baseURL)) ||
        url.startsWith('data:') ||
        url.startsWith('blob:') ||
        url.startsWith('about:')
      ) {
        await route.continue();
        return;
      }
      await route.abort();
    });
    await installE2eApiFixture(page);
    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: { postgres: { ok: true, latencyMs: 2 }, redis: { ok: true, latencyMs: 1 } },
        }),
      });
    });

    await page.goto('/app?demo=diagnostics');

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#isolation-badge')).toHaveText('isolation: strict');
    const sandboxState = await frame.locator('body').evaluate(() => ({
      hasThree: 'THREE' in window,
      threeResources: performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((name) => name.includes('/vendor/three/')),
    }));
    expect(sandboxState.hasThree).toBe(false);
    expect(sandboxState.threeResources).toEqual([]);
  });

  test('degrades gracefully when WebGL is unavailable without triggering Self-Healing', async ({
    page,
    baseURL,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);

    await page.addInitScript(() => {
      const originalGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(
        this: HTMLCanvasElement,
        type: string,
        ...args: unknown[]
      ) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
        return Reflect.apply(originalGetContext, this, [type, ...args]);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });

    const counters = await installThreeLabSession(page, THREE_TEST_LAB_HTML, baseURL);
    await page.goto('/app');

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#three-fallback')).toBeVisible();
    await expect(frame.locator('#three-fallback')).toContainText('不支持 WebGL');
    await expect(frame.locator('#three-state')).toHaveText('fallback-ready');

    const webglAvailable = await frame.locator('#three-state').evaluate(() => {
      const hostWindow = window as unknown as { TutorBridge?: { supportsWebGL?: () => boolean } };
      return hostWindow.TutorBridge?.supportsWebGL?.();
    });
    expect(webglAvailable).toBe(false);

    await page.waitForTimeout(300);
    expect(counters.healCalls).toBe(0);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
