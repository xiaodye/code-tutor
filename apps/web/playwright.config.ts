import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.WEB_TEST_PORT ?? 3100);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const STUB_API_PORT = Number(process.env.E2E_API_STUB_PORT ?? 3101);
const STUB_API_URL = `http://127.0.0.1:${STUB_API_PORT}`;
const useSystemChrome =
  !process.env.CI &&
  !process.env.PLAYWRIGHT_FORCE_BUNDLED &&
  existsSync('/Applications/Google Chrome.app');
const childEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    launchOptions: {
      // 无头环境启用软件 WebGL（SwiftShader），保证离屏 Three.js 课件在 CI 上可渲染。
      args: [
        '--ignore-gpu-blocklist',
        '--enable-unsafe-swiftshader',
        ...(process.env.CI ? ['--use-angle=swiftshader'] : []),
      ],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(useSystemChrome ? { channel: 'chrome' } : {}),
      },
    },
  ],
  webServer: [
    {
      // 页面初始化会读取 memory graph / sessions / token ledger；提供最小只读 API 桩，
      // 让未显式 mock 的接口不再落到不存在的 127.0.0.1:3001 而返回 502。
      command: 'node e2e/stub-api.mjs',
      env: { ...childEnv, API_STUB_PORT: String(STUB_API_PORT) },
      url: `${STUB_API_URL}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `pnpm exec vite dev --port ${PORT} --host 127.0.0.1 --bypass-lock`,
      env: { ...childEnv, API_PROXY_TARGET: STUB_API_URL },
      url: BASE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
