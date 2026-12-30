import { expect, test } from '@playwright/test';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const TURN_ID = '22222222-2222-4222-8222-222222222222';
const USER_TURN_ID = '33333333-3333-4333-8333-333333333333';
const WORKSPACE_ID = '77777777-7777-4777-8777-777777777777';

function formatSse(events: Array<{ id: string; payload: unknown }>): string {
  return events
    .map(
      (ev) =>
        `id: ${ev.id}\nevent: ${(ev.payload as { type: string }).type}\ndata: ${JSON.stringify({
          id: ev.id,
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          timestamp: '2026-12-31T00:00:00.000Z',
          payload: ev.payload,
        })}\n\n`,
    )
    .join('');
}

test.describe('Issue 08: Local source mount, AST outline & clickable chat citations', () => {
  test('mounts local directory, displays file tree & Redis-cached AST outline, and jumps to cited lines from chat', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const localWorkspace = {
      id: WORKSPACE_ID,
      sessionId: SESSION_ID,
      name: 'demo-graph-repo',
      kind: 'local',
      rootPath: '/tmp/demo-graph-repo',
      repoUrl: null,
      branch: null,
      status: 'ready',
      errorMessage: null,
      jobId: null,
      fileCount: 2,
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    };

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

    await page.route('**/api/sessions', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ sessions: [] }),
        });
        return;
      }
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: SESSION_ID,
          title: '源码精读会话',
          activeLabId: null,
          activeWorkspaceId: WORKSPACE_ID,
          modelProvider: 'openai',
          modelName: 'gpt-4.1',
          createdAt: '2026-12-31T00:00:00.000Z',
          updatedAt: '2026-12-31T00:00:00.000Z',
        }),
      });
    });

    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'X-Turn-Id': TURN_ID,
        },
        body: formatSse([
          {
            id: '1-1',
            payload: {
              type: 'turn_started',
              turnId: TURN_ID,
              sessionId: SESSION_ID,
              userTurnId: USER_TURN_ID,
            },
          },
          {
            id: '1-2',
            payload: {
              type: 'text_delta',
              delta: '请查看 [src/dijkstra.ts:6-9] 的边松弛逻辑。',
            },
          },
          {
            id: '1-3',
            payload: {
              type: 'turn_completed',
              turnId: TURN_ID,
              text: '请查看 [src/dijkstra.ts:6-9] 的边松弛逻辑。',
              thinking: '',
              labId: null,
            },
          },
        ]),
      });
    });

    await page.route('**/api/sources/workspaces', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ workspaces: [] }),
      });
    });

    await page.route('**/api/sources/local', async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(localWorkspace),
      });
    });

    await page.route(`**/api/sources/workspaces/${WORKSPACE_ID}/tree`, async (route) => {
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
                  name: 'dijkstra.ts',
                  path: 'src/dijkstra.ts',
                  kind: 'file',
                  size: 320,
                  language: 'typescript',
                },
              ],
            },
          ],
        }),
      });
    });

    await page.route(`**/api/sources/workspaces/${WORKSPACE_ID}/file**`, async (route) => {
      const codeLines = [
        'export interface GraphEdge {',
        '  to: string;',
        '  weight: number;',
        '}',
        '',
        'export function relaxEdge(distU: number, weight: number, distV: number): number {',
        '  const candidate = distU + weight;',
        '  return candidate < distV ? candidate : distV;',
        '}',
      ];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          path: 'src/dijkstra.ts',
          language: 'typescript',
          totalLines: codeLines.length,
          startLine: 1,
          endLine: codeLines.length,
          content: codeLines.join('\n'),
          lines: codeLines.map((text, idx) => ({ lineNumber: idx + 1, text })),
        }),
      });
    });

    await page.route(`**/api/sources/workspaces/${WORKSPACE_ID}/symbols**`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          path: 'src/dijkstra.ts',
          language: 'typescript',
          cached: true,
          symbols: [
            {
              name: 'GraphEdge',
              kind: 'interface',
              line: 1,
              endLine: 4,
              exported: true,
              signature: 'interface GraphEdge',
            },
            {
              name: 'relaxEdge',
              kind: 'function',
              line: 6,
              endLine: 9,
              exported: true,
              signature: 'function relaxEdge(distU, weight, distV)',
            },
          ],
        }),
      });
    });

    await page.goto('/source');
    await expect(page.getByTestId('health-badge')).toContainText('PG + Redis 就绪');

    // 1. Mount local directory and verify directory tree renders
    await page.getByTestId('mount-local-input').fill('/tmp/demo-graph-repo');
    await page.getByTestId('mount-local-btn').click();
    await expect(page.getByTestId('source-file-src/dijkstra.ts')).toBeVisible();

    // 2. Switch to live mode, ask tutor, and click [src/dijkstra.ts:6-9] citation -> highlights lines 6-9 + shows AST outline
    await page.getByTestId('demo-mode-settings-btn').click();
    await page.getByTestId('api-key-input').fill('sk-source-e2e');
    await page.getByTestId('save-model-settings-btn').click();

    await page.getByTestId('chat-input').fill('带我精读 relaxEdge');
    await page.getByTestId('chat-send-btn').click();

    await page.getByTestId('source-citation-link').first().click();
    await expect(page.getByTestId('source-code-viewer')).toContainText('relaxEdge');
    await expect(page.locator('[data-line-number="6"]')).toHaveAttribute(
      'data-highlighted',
      'true',
    );
    await expect(page.getByTestId('ast-cache-badge')).toHaveText('Redis 命中');
    await expect(page.getByTestId('ast-symbol-relaxEdge')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
