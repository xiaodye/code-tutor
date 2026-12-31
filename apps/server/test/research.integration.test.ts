import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  HealthResponseSchema,
  SessionDetailResponseSchema,
  type TutorSseEnvelope,
} from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import {
  createResearchService,
  extractReadableTextFromHtml,
  extractUrlsFromText,
} from '../src/services/research.service.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseEnvelopes(raw: string): TutorSseEnvelope[] {
  const blocks = raw.split('\n\n').filter((b) => b.trim().length > 0);
  const events: TutorSseEnvelope[] = [];
  for (const block of blocks) {
    const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
    if (dataLine) {
      events.push(JSON.parse(dataLine.slice('data: '.length)) as TutorSseEnvelope);
    }
  }
  return events;
}

describe('SearXNG autonomous research, SSRF protection, degradation, and research_step trace', () => {
  let stubServer: Server;
  let stubBaseUrl: string;
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    stubServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');

      if (url.pathname === '/search') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            query: url.searchParams.get('q') ?? '',
            results: [
              {
                title: 'Raft Paper Summary',
                url: `${stubBaseUrl}/article`,
                content: 'Understandable consensus algorithm &amp; quorum safety.',
              },
              {
                title: 'Duplicate Entry',
                url: `${stubBaseUrl}/article`,
                content: 'Should be deduplicated.',
              },
              {
                title: 'Slow Endpoint',
                url: `${stubBaseUrl}/slow`,
                content: 'Simulates slow remote host.',
              },
            ],
          }),
        );
        return;
      }

      if (url.pathname === '/article') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`
          <html>
            <head><title>Raft Consensus Guide</title></head>
            <body>
              <nav>Menu noise that should be stripped</nav>
              <script>console.log('ignored script')</script>
              <article>
                <h1>Raft Consensus</h1>
                <p>Raft splits consensus into <strong>leader election</strong> and log replication.</p>
                <ul><li>Follower</li><li>Candidate</li><li>Leader</li></ul>
              </article>
              <footer>Footer noise</footer>
            </body>
          </html>
        `);
        return;
      }

      if (url.pathname === '/redirect-to-loopback') {
        res.writeHead(302, { Location: 'http://127.0.0.1:9999/secret' });
        res.end();
        return;
      }

      if (url.pathname === '/fail-500') {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal Error');
        return;
      }

      if (url.pathname === '/slow') {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'text/plain' });
            res.end('too late');
          }
        }, 500);
        return;
      }

      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => {
      stubServer.listen(0, '127.0.0.1', resolve);
    });
    const addr = stubServer.address() as AddressInfo;
    stubBaseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => stubServer.close(() => resolve()));
  });

  it('extracts URLs from learner text and cleans HTML into compact readable text', () => {
    const urls = extractUrlsFromText(
      '请帮我读一下 https://raft.github.io/raft.pdf，还有 https://example.com/a。以及重复的 https://raft.github.io/raft.pdf',
    );
    expect(urls).toEqual(['https://raft.github.io/raft.pdf', 'https://example.com/a']);

    const extracted = extractReadableTextFromHtml(
      '<html><head><title>Test &amp; Page</title></head><body><script>bad()</script><article><h2>Heading</h2><p>Hello <b>World</b></p></article></body></html>',
    );
    expect(extracted.title).toBe('Test & Page');
    expect(extracted.content).toContain('## Heading');
    expect(extracted.content).toContain('Hello World');
    expect(extracted.content).not.toContain('bad()');
  });

  it('blocks loopback, private RFC1918, link-local, non-http protocols, and DNS rebinding to private IPs', async () => {
    const service = createResearchService({
      searxngBaseUrl: stubBaseUrl,
      dnsLookupFn: async (hostname) => {
        if (hostname === 'rebind.example.com') {
          return [{ address: '169.254.169.254', family: 4 }];
        }
        return [{ address: '93.184.216.34', family: 4 }];
      },
      fetchFn: async () => new Response('should never be called', { status: 200 }),
    });

    const checks = await Promise.all([
      service.fetchWebpage('http://127.0.0.1:8080/admin'),
      service.fetchWebpage('http://localhost:3000/secret'),
      service.fetchWebpage('http://10.0.0.5/internal'),
      service.fetchWebpage('http://192.168.1.10/router'),
      service.fetchWebpage('http://[::1]/loopback'),
      service.fetchWebpage('file:///etc/passwd'),
      service.fetchWebpage('https://rebind.example.com/metadata'),
    ]);

    for (const result of checks) {
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
    }
  });

  it('deduplicates search results by domain and filters low-quality domains', async () => {
    const service = createResearchService({
      searxngBaseUrl: 'https://searx.example',
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            results: [
              { title: 'A1', url: 'https://www.docs.example.com/a', content: 'a' },
              { title: 'A2', url: 'https://docs.example.com/b', content: 'dup domain' },
              { title: 'Pin', url: 'https://www.pinterest.com/x', content: 'low quality' },
              { title: 'B1', url: 'https://wiki.example.org/b', content: 'b' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    const res = await service.webSearch('test');
    expect(res.ok).toBe(true);
    expect(res.results.map((r) => r.title)).toEqual(['A1', 'B1']);
    expect(res.results[0]?.domain).toBe('docs.example.com');
  });

  it('returns soft failures on unreachable SearXNG, HTTP 500, and timeout without throwing', async () => {
    const service = createResearchService({
      searxngBaseUrl: 'http://127.0.0.1:1',
      allowLoopbackForTests: true,
      requestTimeoutMs: 120,
    });

    const searchDown = await service.webSearch('raft consensus');
    expect(searchDown.ok).toBe(false);
    expect(searchDown.results).toEqual([]);
    expect(searchDown.error).toContain('降级');

    const page500 = await service.fetchWebpage(`${stubBaseUrl}/fail-500`);
    expect(page500.ok).toBe(false);
    expect(page500.error).toContain('HTTP 500');

    const slowPage = await service.fetchWebpage(`${stubBaseUrl}/slow`);
    expect(slowPage.ok).toBe(false);
    expect(slowPage.error).toBeTruthy();
  });

  it('reports PG+Redis healthy while flagging researchDegraded when SearXNG is unreachable', async () => {
    const ctx = createIntegrationTestContext([], {
      searxngBaseUrl: 'http://127.0.0.1:1',
      researchOptions: { requestTimeoutMs: 120 },
    });
    try {
      const res = await ctx.app.request('/api/health');
      expect(res.status).toBe(200);
      const body = HealthResponseSchema.parse(await res.json());
      expect(body.status).toBe('ok');
      expect(body.researchDegraded).toBe(true);
      expect(body.services.postgres.ok).toBe(true);
      expect(body.services.redis.ok).toBe(true);
      expect(body.services.searxng?.ok).toBe(false);
    } finally {
      await ctx.cleanup();
    }
  });

  it('reports searxng.ok === true and researchDegraded === false when SearXNG is reachable', async () => {
    const ctx = createIntegrationTestContext([], {
      searxngBaseUrl: stubBaseUrl,
      researchOptions: { allowLoopbackForTests: true, requestTimeoutMs: 2_000 },
    });
    try {
      const res = await ctx.app.request('/api/health');
      expect(res.status).toBe(200);
      const body = HealthResponseSchema.parse(await res.json());
      expect(body.status).toBe('ok');
      expect(body.researchDegraded).toBe(false);
      expect(body.services.postgres.ok).toBe(true);
      expect(body.services.redis.ok).toBe(true);
      expect(body.services.searxng?.ok).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });

  it('executes web_search + fetch_webpage tools, emits research_step SSE events, and persists trace on turn', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-search-1',
              name: 'web_search',
              arguments: { query: 'Raft consensus quorum' },
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-fetch-1',
              name: 'fetch_webpage',
              arguments: { url: `${stubBaseUrl}/article` },
            },
            {
              type: 'tool_call',
              id: 'tc-fetch-skip',
              name: 'fetch_webpage',
              arguments: { url: `${stubBaseUrl}/fail-500` },
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [
            { type: 'text_delta', text: '我已调研并核验了 Raft 多数派资料。' },
            { type: 'usage', inputTokens: 80, outputTokens: 20 },
            { type: 'done' },
          ],
        },
      ],
      {
        searxngBaseUrl: stubBaseUrl,
        researchOptions: { allowLoopbackForTests: true, requestTimeoutMs: 2_000 },
      },
    );

    try {
      await ensureSchema(ctx.database.pool);

      const sessionRes = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '调研轨迹测试会话',
          modelProvider: 'deepseek',
          modelName: 'deepseek-reasoner',
        }),
      });
      const session = (await sessionRes.json()) as { id: string };
      createdSessionIds.push(session.id);

      const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `帮我查一下 Raft 多数派，参考 ${stubBaseUrl}/article`,
          modelConfig: {
            provider: 'deepseek',
            model: 'deepseek-reasoner',
            apiKey: 'sk-test-fake',
          },
        }),
      });
      expect(turnRes.status).toBe(200);
      const sseText = await turnRes.text();
      const events = parseSseEnvelopes(sseText);

      const researchEvents = events.filter((e) => e.payload.type === 'research_step');
      expect(researchEvents.length).toBeGreaterThanOrEqual(4);

      const statuses = researchEvents.map((e) =>
        e.payload.type === 'research_step'
          ? `${e.payload.step.stepId}:${e.payload.step.status}`
          : '',
      );
      expect(statuses).toContain('tc-search-1:done');
      expect(statuses).toContain('tc-fetch-1:done');
      expect(statuses).toContain('tc-fetch-skip:skipped');

      // Verify pasted URL hint was injected into the LLM request
      const firstCallContent =
        ctx.fakeLlm.requests[0]?.messages.map((m) => m.content).join('\n') ?? '';
      expect(firstCallContent).toContain(`${stubBaseUrl}/article`);

      // Verify researchSteps persisted on the assistant turn in PostgreSQL
      const detailRes = await ctx.app.request(`/api/sessions/${session.id}`);
      const detail = SessionDetailResponseSchema.parse(await detailRes.json());
      const assistantTurn = detail.turns.find((t) => t.role === 'assistant');
      expect(assistantTurn?.researchSteps).toHaveLength(3);
      expect(
        assistantTurn?.researchSteps.find((s) => s.stepId === 'tc-search-1')?.resultCount,
      ).toBe(2);
      expect(assistantTurn?.researchSteps.find((s) => s.stepId === 'tc-fetch-1')?.title).toBe(
        'Raft Consensus Guide',
      );
      expect(assistantTurn?.researchSteps.find((s) => s.stepId === 'tc-fetch-skip')?.status).toBe(
        'skipped',
      );
    } finally {
      if (createdSessionIds.length > 0) {
        await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])', [
          createdSessionIds,
        ]);
      }
      await ctx.cleanup();
    }
  });
});
