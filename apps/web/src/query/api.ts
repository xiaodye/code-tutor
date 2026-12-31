import {
  HealthResponseSchema,
  LearningSessionSchema,
  ModelConfigResponseSchema,
  type CreateSessionInput,
  type HealthResponse,
  type LearningSession,
  type PublicModelConfig,
  type SaveModelConfigInput,
} from '@code-tutor/shared';

/** 归一化后的 API 请求错误（携带 HTTP 状态与服务端业务错误码） */
export class ApiError extends Error {
  /** HTTP 响应状态码 */
  readonly status: number;
  /** 服务端返回的业务错误码（响应体未提供时为 undefined） */
  readonly code?: string;

  /**
   * @param message 面向用户的中文错误提示
   * @param status HTTP 响应状态码
   * @param code 服务端业务错误码
   */
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** 健康检查查询结果（网络失败或格式异常也作为正常数据返回，以保留界面降级语义） */
export interface HealthQueryResult {
  /** 解析成功的健康响应；失败时为 null */
  health: HealthResponse | null;
  /** 面向界面的错误文案；未失败时为 null */
  error: string | null;
}

/** JSON 请求参数 */
interface JsonRequestOptions<T> {
  /** HTTP 方法，默认 GET */
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** 序列化为 JSON 的请求体；省略时不发送请求体 */
  body?: unknown;
  /** 可选中止信号，用于查询被取消时同步中止浏览器请求 */
  signal?: AbortSignal;
  /** 是否跳过非 2xx 状态检查并继续解析响应体（健康检查 503 降级语义专用） */
  allowNonOk?: boolean;
  /** 响应 JSON 的解析与校验函数 */
  parse: (json: unknown) => T;
  /** 响应失败且服务端未返回 message 时使用的兜底提示 */
  fallbackMessage: string;
}

/**
 * 读取服务端错误响应中的业务错误码与提示文案。
 * @param response 非 2xx 的响应
 * @param fallbackMessage 服务端未提供 message 时的兜底文案
 * @returns
 */
async function readApiError(
  response: Response,
  fallbackMessage: string,
): Promise<{ message: string; code?: string }> {
  try {
    const body = (await response.json()) as { message?: unknown; code?: unknown };
    if (typeof body.message === 'string' && body.message.trim()) {
      return {
        message: body.message,
        code: typeof body.code === 'string' ? body.code : undefined,
      };
    }
  } catch {
    // 忽略非 JSON 错误体
  }
  return { message: fallbackMessage };
}

/**
 * 发送同源 JSON 请求，统一携带 Cookie、解析并使用共享 Schema 校验响应。
 * 流式与命令式请求（SSE、快照 PATCH 等）刻意不经过该封装。
 * @param path 同源 `/api/*` 路径
 * @param options
 * @returns
 */
async function requestJson<T>(path: string, options: JsonRequestOptions<T>): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  if (!response.ok && !options.allowNonOk) {
    const { message, code } = await readApiError(response, options.fallbackMessage);
    throw new ApiError(message, response.status, code);
  }
  const json: unknown = await response.json();
  return options.parse(json);
}

/**
 * 解析会话列表响应；非对象或缺少 sessions 数组时抛出格式错误。
 * @param json 原始响应 JSON
 * @returns
 */
function parseSessionsList(json: unknown): LearningSession[] {
  if (!json || typeof json !== 'object') {
    throw new Error('学习会话列表响应格式异常');
  }
  const raw = (json as { sessions?: unknown }).sessions;
  if (!Array.isArray(raw)) {
    throw new Error('学习会话列表响应格式异常');
  }
  return raw.map((item) => LearningSessionSchema.parse(item));
}

/**
 * 获取健康检查状态与降级信息。
 * 保留现状语义：网络异常、离线、非 2xx 但响应体合法（如 503 降级）都不抛出，而是归一化为结果数据或错误文案。
 * @param signal 可选中止信号（查询取消时透传）
 * @returns
 */
export async function fetchHealthStatus(signal?: AbortSignal): Promise<HealthQueryResult> {
  try {
    return await requestJson('/api/health', {
      signal,
      allowNonOk: true,
      parse: (json) => {
        const parsed = HealthResponseSchema.safeParse(json);
        return parsed.success
          ? { health: parsed.data, error: null }
          : { health: null, error: '健康检查响应格式异常' };
      },
      fallbackMessage: '无法连接后端服务',
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return {
      health: null,
      error: err instanceof Error ? err.message : '无法连接后端服务',
    };
  }
}

/**
 * 获取当前用户的脱敏模型配置；未配置、未登录或请求失败时返回 null，与既有初始化行为一致。
 * @param signal
 * @returns
 */
export async function fetchModelConfig(signal?: AbortSignal): Promise<PublicModelConfig | null> {
  try {
    const parsed = await requestJson('/api/model-config', {
      signal,
      parse: (json) => ModelConfigResponseSchema.parse(json),
      fallbackMessage: '加载模型配置失败',
    });
    return parsed.configured ? parsed.config : null;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

/**
 * 获取当前用户的学习会话列表。
 * @param signal
 * @returns
 */
export async function fetchSessions(signal?: AbortSignal): Promise<LearningSession[]> {
  return requestJson('/api/sessions', {
    signal,
    parse: parseSessionsList,
    fallbackMessage: '加载学习会话失败',
  });
}

/**
 * 新建学习会话。
 * @param input
 * @returns
 */
export async function createSession(input: CreateSessionInput): Promise<LearningSession> {
  return requestJson('/api/sessions', {
    method: 'POST',
    body: input,
    parse: (json) => LearningSessionSchema.parse(json),
    fallbackMessage: '创建学习会话失败',
  });
}

/**
 * 重命名指定学习会话。
 * @param sessionId
 * @param title
 * @returns
 */
export async function renameSession(sessionId: string, title: string): Promise<LearningSession> {
  return requestJson(`/api/sessions/${sessionId}`, {
    method: 'PATCH',
    body: { title },
    parse: (json) => LearningSessionSchema.parse(json),
    fallbackMessage: '重命名会话失败',
  });
}

/**
 * 删除指定学习会话。
 * @param sessionId
 * @returns
 */
export async function deleteSession(sessionId: string): Promise<void> {
  await requestJson(`/api/sessions/${sessionId}`, {
    method: 'DELETE',
    parse: () => undefined,
    fallbackMessage: '删除学习会话失败',
  });
}

/**
 * 保存当前用户的模型配置，返回服务端脱敏后的配置视图。
 * @param input
 * @returns
 */
export async function saveModelConfig(input: SaveModelConfigInput): Promise<PublicModelConfig> {
  const parsed = await requestJson('/api/model-config', {
    method: 'PUT',
    body: input,
    parse: (json) => ModelConfigResponseSchema.parse(json),
    fallbackMessage: '保存模型配置失败',
  });
  if (!parsed.configured) {
    throw new Error('保存模型配置失败');
  }
  return parsed.config;
}

/**
 * 清除当前用户的模型配置。
 * @returns
 */
export async function clearModelConfig(): Promise<void> {
  await requestJson('/api/model-config', {
    method: 'DELETE',
    parse: () => undefined,
    fallbackMessage: '清除模型配置失败',
  });
}
