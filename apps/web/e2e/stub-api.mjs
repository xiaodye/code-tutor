import { createServer } from 'node:http';

/**
 * E2E 专用的轻量 API 桩：只提供页面初始化阶段会主动拉取的只读接口。
 * 测试自身关心业务交互时，仍在 Playwright 网络边界逐条 route.fulfill；
 * 未被测试显式拦截的写接口会返回 404 并打日志，避免静默掩盖遗漏。
 */
const port = Number(process.env.API_STUB_PORT ?? 3001);

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  const method = req.method ?? 'GET';

  if (method === 'GET' && url.pathname === '/api/health') {
    sendJson(res, 200, {
      status: 'ok',
      researchDegraded: false,
      timestamp: new Date().toISOString(),
      services: {
        postgres: { ok: true, latencyMs: 1 },
        redis: { ok: true, latencyMs: 1 },
        searxng: { ok: true, latencyMs: 1 },
      },
    });
    return;
  }

  if (method === 'GET' && url.pathname === '/api/auth/me') {
    sendJson(res, 401, { code: 'UNAUTHORIZED', message: '未登录' });
    return;
  }

  if (method === 'GET' && url.pathname === '/api/model-config') {
    sendJson(res, 401, { code: 'UNAUTHORIZED', message: '未登录' });
    return;
  }

  if (method === 'GET' && url.pathname === '/api/memory/graph') {
    // 返回不满足 MemoryGraphResponseSchema 的 200 响应，触发前端回退到预置演示图谱；
    // 直接返回空图谱会让依赖“到期复习角标”的离线用例失去种子数据。
    sendJson(res, 200, {});
    return;
  }

  if (method === 'GET' && url.pathname === '/api/sessions') {
    sendJson(res, 200, { sessions: [] });
    return;
  }

  if (method === 'GET' && url.pathname === '/api/observability/ledger') {
    sendJson(res, 200, { totalTokens: 0, totalDurationMs: 0, byScene: [] });
    return;
  }

  console.warn(`[e2e-stub-api] unhandled ${method} ${url.pathname}`);
  sendJson(res, 404, {
    code: 'NOT_FOUND',
    message: `E2E stub 未实现 ${method} ${url.pathname}，请在测试中显式拦截该请求。`,
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[e2e-stub-api] listening on http://127.0.0.1:${port}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
