import { expect, test } from '@playwright/test';

const GH_WORKSPACE_ID = '88888888-8888-4888-8888-888888888888';

test.describe('Issue 09: BullMQ async worker & GitHub public repo shallow clone', () => {
  test('submits GitHub repo URL non-blockingly, displays live BullMQ status transitions, and exposes cloned tree & AST symbols', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    let pollCount = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: { postgres: { ok: true, latencyMs: 3 }, redis: { ok: true, latencyMs: 1 } },
        }),
      });
    });

    await page.route('**/api/sources/workspaces', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ workspaces: [] }),
      });
    });

    await page.route('**/api/sources/github', async (route) => {
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({
          jobId: 'gh-job-42',
          workspace: {
            id: GH_WORKSPACE_ID,
            sessionId: null,
            name: 'octocat/hello-world',
            kind: 'github',
            rootPath: null,
            repoUrl: 'https://github.com/octocat/hello-world.git',
            branch: null,
            status: 'queued',
            errorMessage: null,
            jobId: 'gh-job-42',
            fileCount: 0,
            createdAt: '2026-12-31T00:00:00.000Z',
            updatedAt: '2026-12-31T00:00:00.000Z',
          },
        }),
      });
    });

    await page.route('**/api/jobs/gh-job-42', async (route) => {
      pollCount += 1;
      const done = pollCount >= 2;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jobId: 'gh-job-42',
          queue: 'codetutor-source-import',
          state: done ? 'completed' : 'active',
          attemptsMade: 1,
          maxAttempts: 3,
          progress: done ? 100 : 40,
          workspaceId: GH_WORKSPACE_ID,
          failedReason: null,
          createdAt: '2026-12-31T00:00:00.000Z',
          finishedAt: done ? '2026-12-31T00:00:02.000Z' : null,
        }),
      });
    });

    await page.route(`**/api/sources/workspaces/${GH_WORKSPACE_ID}`, async (route) => {
      const done = pollCount >= 2;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: GH_WORKSPACE_ID,
          sessionId: null,
          name: 'octocat/hello-world',
          kind: 'github',
          rootPath: done ? '/tmp/cache/octocat__hello-world' : null,
          repoUrl: 'https://github.com/octocat/hello-world.git',
          branch: null,
          status: done ? 'ready' : 'cloning',
          errorMessage: null,
          jobId: 'gh-job-42',
          fileCount: done ? 8 : 0,
          createdAt: '2026-12-31T00:00:00.000Z',
          updatedAt: '2026-12-31T00:00:02.000Z',
        }),
      });
    });

    await page.route(`**/api/sources/workspaces/${GH_WORKSPACE_ID}/tree`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tree: [
            {
              name: 'src',
              path: 'src',
              kind: 'directory',
              children: [
                {
                  name: 'raft.ts',
                  path: 'src/raft.ts',
                  kind: 'file',
                  size: 240,
                  language: 'typescript',
                },
              ],
            },
          ],
        }),
      });
    });

    await page.route(`**/api/sources/workspaces/${GH_WORKSPACE_ID}/file**`, async (route) => {
      const lines = [
        'export function hasQuorum(votes: number, size: number): boolean {',
        '  return votes > Math.floor(size / 2);',
        '}',
      ];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          path: 'src/raft.ts',
          language: 'typescript',
          totalLines: 3,
          startLine: 1,
          endLine: 3,
          content: lines.join('\n'),
          lines: lines.map((text, idx) => ({ lineNumber: idx + 1, text })),
        }),
      });
    });

    await page.route(`**/api/sources/workspaces/${GH_WORKSPACE_ID}/symbols**`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          path: 'src/raft.ts',
          language: 'typescript',
          cached: false,
          symbols: [
            {
              name: 'hasQuorum',
              kind: 'function',
              line: 1,
              endLine: 3,
              exported: true,
              signature: 'function hasQuorum(votes, size)',
            },
          ],
        }),
      });
    });

    await page.goto('/source');
    await expect(page.getByTestId('health-badge')).toContainText('PG + Redis 就绪');

    await page.getByTestId('source-mode-github').click();
    await page.getByTestId('import-github-input').fill('https://github.com/octocat/hello-world');
    await page.getByTestId('import-github-btn').click();

    await expect(page.getByTestId('github-import-status')).toContainText('就绪', { timeout: 5000 });
    await expect(page.getByTestId('source-file-src/raft.ts')).toBeVisible();

    await page.getByTestId('source-file-src/raft.ts').click();
    await expect(page.getByTestId('source-code-viewer')).toContainText('hasQuorum');
    await expect(page.getByTestId('ast-symbol-hasQuorum')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
