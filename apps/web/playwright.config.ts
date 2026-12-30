import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.WEB_TEST_PORT ?? 3100);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const useSystemChrome =
  !process.env.CI &&
  !process.env.PLAYWRIGHT_FORCE_BUNDLED &&
  existsSync('/Applications/Google Chrome.app');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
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
  webServer: {
    command: `pnpm exec vite dev --port ${PORT} --host 127.0.0.1 --bypass-lock`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
