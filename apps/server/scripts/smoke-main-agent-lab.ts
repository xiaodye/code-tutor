import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDatabaseClient } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { createRedisClient } from '../src/redis/client.js';
import { parseEncryptionKey } from '../src/security/crypto.js';
import { SESSION_COOKIE_NAME } from '../src/services/auth.service.js';

/**
 * 真实模型试跑：会在目标数据库执行迁移、注册并清理一个临时用户、写入真实 API Key 并产生计费调用。
 * 仅在显式设置 `SMOKE_ALLOW_REAL_DB=1` 且指向可丢弃的开发/测试数据库时运行。
 */

interface SmokeEvent {
  type: string;
  atMs: number;
  payload: Record<string, unknown>;
}

interface TurnResult {
  status: number;
  durationMs: number;
  events: SmokeEvent[];
  firstLabReadyMs: number | null;
  firstLabUpdatedMs: number | null;
  labId: string | null;
  labHtmlChars: number | null;
  errors: string[];
  tools: Array<{ name: string; isError: boolean; summary: string; atMs: number }>;
}

const CREATE_LONG_LAB_MESSAGE = [
  '请直接创建一份完整、可运行、内容丰富的交互式课件（不需要写活教材，也不要创建教材）。',
  '主题：TCP Reno 拥塞控制。',
  '必须包含：',
  '1) Canvas 2D 或 Chart.js 的 cwnd / ssthresh 随 RTT 演化的动态图表，可步进或播放；',
  '2) 慢启动、拥塞避免、快恢复、超时重传四个阶段的逐步演示与当前阶段高亮；',
  '3) 可调初始 ssthresh、初始 cwnd、丢包/超时事件触发；',
  '4) 事件日志与一段随步进同步高亮的伪代码面板；',
  '5) 至少一道交互小测与即时反馈；',
  '6) 使用 window.TutorBridge.syncState / emitMilestone / onThemeChange，明暗主题同步，响应式布局。',
  '请通过 create_interactive_lab 提交完整单文件 HTML（内联 style/script，无外部 CDN、无 ESM import）。',
  '请自行确保 HTML 完整闭合、内联脚本语法正确；提交前检查一遍。',
].join('\n');

const RETRY_MESSAGE = [
  '这是校验反馈链路的真实试跑。请创建一个交互式课件（不需要活教材），主题：二分查找边界与循环不变量。',
  '要求在同一个回合内完成以下两步：',
  'A. 第一次调用 create_interactive_lab 时，**故意提交一份缺少结尾 </html> 的候选 HTML**（其余内容完整即可）；',
  'B. 收到工具返回的校验诊断后，必须立即依据诊断在同一轮再次调用 create_interactive_lab，提交一份完整、闭合、语法正确、可直接运行的最终 HTML。',
  '不要跳过 A，也不要只口头描述失败；必须最终让课件创建成功。最终课件包含：可调数组长度、双指针步进、区间高亮、步骤日志、伪代码高亮与小测。',
].join('\n');

/** 真实模型试跑默认最长等待时间（毫秒），避免流卡住导致脚本挂起 */
const SMOKE_REQUEST_TIMEOUT_MS = 600_000;

const MODIFY_MESSAGE = [
  '请基于刚才那份 TCP Reno 课件原地更新（不要新建第二个课件）：',
  '增加一个「延迟确认」开关：开启后图表与日志需要区分 ACK 数量变化，关闭时保持当前行为；',
  '保留所有已有的阶段演示、图表、事件日志、伪代码面板与测验，并保留原课件 ID 与章节锚点。',
  '请先按 ID 读取当前已保存源码，再提交完整新版 HTML。',
].join('\n');

/**
 * 读取回合 SSE 响应流，归并事件、错误与工具执行结果。
 * @param response 回合 SSE 响应
 * @param startedAt 请求开始时的 performance.now 时间戳
 * @returns
 */
async function readSseTurn(
  response: Response,
  startedAt: number,
): Promise<{ events: SmokeEvent[]; errors: string[]; tools: TurnResult['tools'] }> {
  const events: SmokeEvent[] = [];
  const errors: string[] = [];
  const tools: TurnResult['tools'] = [];
  if (!response.body) return { events, errors, tools };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      const dataLines = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim());
      if (dataLines.length === 0) continue;
      let envelope: { payload?: Record<string, unknown> };
      try {
        envelope = JSON.parse(dataLines.join('\n')) as { payload?: Record<string, unknown> };
      } catch {
        continue;
      }
      const payload = envelope.payload;
      if (!payload || typeof payload.type !== 'string') continue;
      const atMs = Math.round(performance.now() - startedAt);
      events.push({ type: payload.type, atMs, payload });
      if (payload.type === 'error') {
        errors.push(String(payload.message ?? payload.code ?? 'unknown error'));
      }
      if (payload.type === 'tool_start') {
        tools.push({
          name: String(payload.toolName),
          isError: false,
          summary: '',
          atMs,
        });
      }
      if (payload.type === 'tool_end') {
        const entry = tools.find((tool) => !tool.summary && tool.name === String(payload.toolName));
        if (entry) {
          entry.isError = payload.isError === true;
          entry.summary = String(payload.summary ?? '');
        }
      }
    }
  }
  return { events, errors, tools };
}

/**
 * 将回合结果裁剪为可记录的摘要指标。
 * @param result 已完成回合的原始结果
 * @returns
 */
function summarizeTurn(result: TurnResult) {
  return {
    status: result.status,
    durationMs: result.durationMs,
    firstLabReadyMs: result.firstLabReadyMs,
    firstLabUpdatedMs: result.firstLabUpdatedMs,
    labId: result.labId,
    labHtmlChars: result.labHtmlChars,
    errors: result.errors,
    tools: result.tools,
    eventCounts: Object.fromEntries(
      [...new Set(result.events.map((event) => event.type))].map((type) => [
        type,
        result.events.filter((event) => event.type === type).length,
      ]),
    ),
  };
}

/**
 * 发起一个真实对话回合并读取 SSE 直到终态。
 * @param app 已组装的 Hono 应用
 * @param cookie 当前临时用户的会话 Cookie
 * @param sessionId 目标学习会话 UUID
 * @param message 发送给主 Agent 的文本
 * @param labId 可选的目标交互课件 UUID
 * @returns
 */
async function sendTurn(
  app: ReturnType<typeof createApp>,
  cookie: string,
  sessionId: string,
  message: string,
  labId?: string,
): Promise<TurnResult> {
  const startedAt = performance.now();
  const response = await app.request(`/api/sessions/${sessionId}/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ message, ...(labId ? { labId } : {}) }),
    signal: AbortSignal.timeout(SMOKE_REQUEST_TIMEOUT_MS),
  });
  if (response.status !== 200) {
    const text = await response.text();
    return {
      status: response.status,
      durationMs: Math.round(performance.now() - startedAt),
      events: [],
      firstLabReadyMs: null,
      firstLabUpdatedMs: null,
      labId: null,
      labHtmlChars: null,
      errors: [`HTTP ${response.status}: ${text}`],
      tools: [],
    };
  }
  const { events, errors, tools } = await readSseTurn(response, startedAt);
  const durationMs = Math.round(performance.now() - startedAt);
  const generated = events.find((event) => event.type === 'lab_generated');
  const updated = events.find((event) => event.type === 'lab_updated');
  const labCandidate = generated?.payload.lab ?? updated?.payload.lab;
  const labPayload: Record<string, unknown> | undefined =
    labCandidate && typeof labCandidate === 'object'
      ? (labCandidate as Record<string, unknown>)
      : undefined;
  const html = labPayload && typeof labPayload.html === 'string' ? labPayload.html : null;
  return {
    status: 200,
    durationMs,
    events,
    firstLabReadyMs: generated?.atMs ?? null,
    firstLabUpdatedMs: updated?.atMs ?? null,
    labId: labPayload ? String(labPayload.id) : null,
    labHtmlChars: html ? html.length : null,
    errors,
    tools,
  };
}

/**
 * 执行真实模型课件试跑，打印包含耗时、工具调用与课件体积的 JSON 摘要。
 * @returns
 */
async function main() {
  if (process.env.SMOKE_ALLOW_REAL_DB !== '1') {
    throw new Error(
      'This smoke runs migrations, registers a real user, makes billable model calls and deletes that user. Set SMOKE_ALLOW_REAL_DB=1 with a disposable/local database to run it.',
    );
  }
  const env = loadEnv();
  const provider = process.env.MODEL_PROVIDER ?? 'deepseek';
  const model = process.env.MODEL_ID ?? 'deepseek-chat';
  const apiKey = process.env.MODEL_API_KEY;
  const baseUrl = process.env.BASE_URL;
  if (!apiKey) {
    throw new Error('MODEL_API_KEY is required in .env for the real-model smoke');
  }

  const database = createDatabaseClient(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL);
  const app = createApp({
    database,
    redis,
    encryptionKey: parseEncryptionKey(env.APP_ENCRYPTION_KEY),
    searxngBaseUrl: env.SEARXNG_BASE_URL,
  });
  let userId: string | null = null;

  try {
    await runMigrations(database);
    const email = `lab-smoke-${randomUUID()}@example.com`;
    const registerRes = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123' }),
    });
    if (!registerRes.ok) {
      throw new Error(`register failed: HTTP ${registerRes.status} ${await registerRes.text()}`);
    }
    const registerBody = (await registerRes.json()) as { user: { id: string } };
    userId = registerBody.user.id;
    const cookieMatch = (registerRes.headers.get('set-cookie') ?? '').match(
      new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`),
    );
    if (!cookieMatch?.[1]) throw new Error('missing session cookie');
    const cookie = `${SESSION_COOKIE_NAME}=${cookieMatch[1]}`;

    const configRes = await app.request('/api/model-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        provider,
        model,
        apiKey,
        ...(baseUrl ? { baseUrl } : {}),
      }),
    });
    if (!configRes.ok) {
      throw new Error(`configure model failed: HTTP ${configRes.status} ${await configRes.text()}`);
    }

    const createSession = async (title: string): Promise<string> => {
      const res = await app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ title, modelProvider: provider, modelName: model }),
      });
      if (!res.ok) throw new Error(`create session failed: HTTP ${res.status}`);
      return ((await res.json()) as { id: string }).id;
    };

    // Scenario A: natural long lab creation, ordinary teaching turn, cross-turn in-place modification.
    const sessionA = await createSession('0022 smoke · TCP Reno 长课件');
    const createTurn = await sendTurn(app, cookie, sessionA, CREATE_LONG_LAB_MESSAGE);
    const labId = createTurn.labId;
    let ordinaryTurn: TurnResult | null = null;
    let modifyTurn: TurnResult | null = null;
    if (labId) {
      ordinaryTurn = await sendTurn(
        app,
        cookie,
        sessionA,
        '请用两三句话解释：为什么 TCP Reno 在快恢复阶段把 ssthresh 设为当前 cwnd 的一半？',
        labId,
      );
      modifyTurn = await sendTurn(app, cookie, sessionA, MODIFY_MESSAGE, labId);
    }
    const detailA = await (
      await app.request(`/api/sessions/${sessionA}`, { headers: { Cookie: cookie } })
    ).json();
    const labsA = (detailA as { labs: Array<Record<string, unknown>> }).labs ?? [];

    // Scenario B: real model returns an invalid first candidate and retries in the same turn.
    const sessionB = await createSession('0022 smoke · 校验失败重提');
    const retryTurn = await sendTurn(app, cookie, sessionB, RETRY_MESSAGE);
    const detailB = await (
      await app.request(`/api/sessions/${sessionB}`, { headers: { Cookie: cookie } })
    ).json();
    const labsB = (detailB as { labs: Array<Record<string, unknown>> }).labs ?? [];

    const summary = {
      provider,
      model,
      baseUrl: baseUrl ?? null,
      sessionA: {
        create: summarizeTurn(createTurn),
        ordinary: ordinaryTurn ? summarizeTurn(ordinaryTurn) : null,
        modify: modifyTurn ? summarizeTurn(modifyTurn) : null,
        persistedLabs: labsA.map((lab) => ({
          id: lab.id,
          title: lab.title,
          status: lab.status,
          sectionId: lab.sectionId,
          htmlChars: typeof lab.html === 'string' ? lab.html.length : 0,
        })),
      },
      sessionB: {
        retry: summarizeTurn(retryTurn),
        persistedLabs: labsB.map((lab) => ({
          id: lab.id,
          title: lab.title,
          status: lab.status,
          htmlChars: typeof lab.html === 'string' ? lab.html.length : 0,
        })),
      },
    };
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    if (userId) {
      await database.pool.query('DELETE FROM users WHERE id = $1', [userId]).catch(() => null);
    }
    await Promise.allSettled([database.close(), redis.close()]);
  }
}

await main();
