import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { ServiceHealth } from '@warm-tutor/shared';

/** 单条联网搜索结果摘要 */
export interface WebSearchResultItem {
  /** 页面标题 */
  title: string;
  /** 目标页面 URL */
  url: string;
  /** 来源网站域名 */
  domain: string;
  /** 搜索结果精简摘要 */
  snippet: string;
}

/** 联网搜索工具结构化返回结果 */
export interface WebSearchResponse {
  /** 搜索是否成功完成 */
  ok: boolean;
  /** 实际检索关键词 */
  query: string;
  /** 去重后的精简结果列表 */
  results: WebSearchResultItem[];
  /** 软失败时的可读降级说明 */
  error?: string;
}

/** 网页正文抓取工具结构化返回结果 */
export interface WebpageFetchResponse {
  /** 抓取与解析是否成功 */
  ok: boolean;
  /** 最终抓取的目标 URL（含重定向后地址） */
  url: string;
  /** 来源域名 */
  domain: string;
  /** 解析出的页面标题 */
  title: string;
  /** 清洗并截断后的紧凑 Markdown/纯文本正文 */
  content: string;
  /** 是否发生过字符截断 */
  truncated: boolean;
  /** 软失败时的可读降级说明 */
  error?: string;
}

/** 创建自主联网调研服务所需的外部网络边界依赖 */
export interface ResearchServiceDeps {
  /** 自托管 SearXNG 服务基础地址 */
  searxngBaseUrl: string;
  /** 可选自定义 fetch 实现（测试仅在最外层网络出口注入） */
  fetchFn?: typeof fetch;
  /** 可选自定义 DNS 解析函数（用于测试 SSRF 防护与私有网段拦截） */
  dnsLookupFn?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  /** 单次请求超时上限（毫秒，默认 8000） */
  requestTimeoutMs?: number;
  /** 网页最大下载字节上限（默认 1.5MB） */
  maxResponseBytes?: number;
  /** 网页正文返回给 Agent 的最大字符上限（默认 6000） */
  maxExtractedChars?: number;
  /** 允许跟随的最大重定向跳数（默认 3） */
  maxRedirects?: number;
  /** 是否放行回环地址（仅用于显式指向本地 HTTP Stub Server 的集成测试，生产默认 false） */
  allowLoopbackForTests?: boolean;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_BYTES = 1_500_000;
const DEFAULT_MAX_CHARS = 6_000;
const DEFAULT_MAX_REDIRECTS = 3;
const MAX_SEARCH_RESULTS = 8;

/** 搜索阶段默认过滤的明显低质量/广告跳转/纯社交内容农场域名 */
const LOW_QUALITY_DOMAINS = new Set([
  'pinterest.com',
  'pinterest.co.uk',
  'pinterest.cn',
  'doubleclick.net',
  'googleadservices.com',
  'facebook.com',
  'instagram.com',
  'tiktok.com',
]);

/**
 * 判断域名是否属于应过滤的低质量/广告跳转域（含子域名匹配）。
 * @param domain 已去除 `www.` 的小写域名
 * @returns
 */
function isLowQualityDomain(domain: string): boolean {
  const lower = domain.toLowerCase();
  for (const blocked of LOW_QUALITY_DOMAINS) {
    if (lower === blocked || lower.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

const URL_IN_TEXT_RE =
  /https?:\/\/[^\s<>"'`\])，。；：！？、（）【】\u3000-\u303f\uff00-\uffef\u4e00-\u9fff]+/gi;

/**
 * 从用户消息文本中提取去重后的 HTTP/HTTPS URL 列表，供私教直接研读用户贴入的参考资料。
 * @param text 用户输入的原始消息文本
 * @returns
 */
export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(URL_IN_TEXT_RE) ?? [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?。，；：！？]+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const href = parsed.toString();
        if (!seen.has(href)) {
          seen.add(href);
          urls.push(href);
        }
      }
    } catch {
      // 忽略无法解析的 URL 片段
    }
  }
  return urls;
}

/**
 * 判断 IPv4 地址是否属于回环、链路本地、私网、CGNAT 或保留网段。
 * @param ip IPv4 地址字符串
 * @returns
 */
function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true; // 100.64.0.0/10
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a !== undefined && a >= 224) return true; // multicast & reserved
  return false;
}

/**
 * 判断 IPv6 地址（含 IPv4 映射地址）是否属于回环、链路本地、ULA 或保留网段。
 * @param rawIp IPv6 地址字符串
 * @returns
 */
function isBlockedIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip === '::' || ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (isIP(mapped) === 4) {
      return isBlockedIpv4(mapped);
    }
    return true;
  }
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
  if (
    ip.startsWith('fe8') ||
    ip.startsWith('fe9') ||
    ip.startsWith('fea') ||
    ip.startsWith('feb')
  ) {
    return true; // link-local fe80::/10
  }
  if (ip.startsWith('ff')) return true; // multicast
  return false;
}

/**
 * 判断单个 IP 地址（IPv4 或 IPv6）是否应被 SSRF 防护策略拦截。
 * @param address IP 地址字符串
 * @returns
 */
export function isBlockedIpAddress(address: string): boolean {
  const normalized = address.replace(/^\[|\]$/g, '');
  const version = isIP(normalized);
  if (version === 4) return isBlockedIpv4(normalized);
  if (version === 6) return isBlockedIpv6(normalized);
  return true;
}

/**
 * 判断主机名是否为明显的本地或内网保留域名。
 * @param hostname URL 主机名
 * @returns
 */
function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  return (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  );
}

/**
 * 校验目标 URL 是否符合安全公网抓取规则（仅限 http/https 且解析后不得指向私网/回环）。
 * @param rawUrl 待校验的 URL 字符串
 * @param dnsLookupFn DNS 解析函数
 * @param allowLoopbackForTests 是否在集成测试中显式放行回环 stub
 * @returns 校验通过时返回解析后的 URL，否则返回拒绝原因
 */
export async function validateSafePublicUrl(
  rawUrl: string,
  dnsLookupFn: (hostname: string) => Promise<Array<{ address: string; family: number }>>,
  allowLoopbackForTests = false,
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: '无效的 URL 格式' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: `出于安全限制，仅允许 http/https 协议（当前：${parsed.protocol}）` };
  }

  if (allowLoopbackForTests) {
    return { ok: true, url: parsed };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(hostname)) {
    return { ok: false, error: `出于 SSRF 防护，已拦截本地或内网域名：${hostname}` };
  }

  if (isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      return { ok: false, error: `出于 SSRF 防护，已拦截受限 IP 地址：${hostname}` };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dnsLookupFn(hostname);
    if (records.length === 0) {
      return { ok: false, error: `域名 DNS 解析无结果：${hostname}` };
    }
    for (const record of records) {
      if (isBlockedIpAddress(record.address)) {
        return {
          ok: false,
          error: `出于 SSRF 防护，域名 ${hostname} 解析到受限内网地址`,
        };
      }
    }
    return { ok: true, url: parsed };
  } catch (err) {
    return {
      ok: false,
      error: `域名 DNS 解析失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * 解码常见 HTML 命名与数字实体。
 * @param input 含 HTML 实体的文本
 * @returns
 */
function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

/**
 * 将原始 HTML 页面清洗为紧凑的 Markdown/纯文本摘录，同时提取 `<title>`。
 * @param html 原始 HTML 响应文本
 * @param maxChars 最大输出字符上限
 * @returns 标题、清洗后正文与是否发生截断
 */
export function extractReadableTextFromHtml(
  html: string,
  maxChars = DEFAULT_MAX_CHARS,
): { title: string; content: string; truncated: boolean } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ? decodeHtmlEntities(
        titleMatch[1]
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim(),
      )
    : '';

  // 优先聚焦 main/article 主体区域以降低导航噪音
  const mainMatch =
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ??
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const bodySource = mainMatch?.[1] ?? html;

  let cleaned = bodySource
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|noscript|svg|iframe|nav|footer|header|aside)[^>]*>[\s\S]*?<\/\1>/gi,
      ' ',
    )
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, '\n\n```\n$1\n```\n\n')
    .replace(/<(p|div|section|br|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  cleaned = decodeHtmlEntities(cleaned)
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length > maxChars) {
    return {
      title,
      content: `${cleaned.slice(0, maxChars).trimEnd()}\n…（正文已按长度上限截断）`,
      truncated: true,
    };
  }
  return { title, content: cleaned, truncated: false };
}

/**
 * 读取 HTTP 响应体并严格限制最大字节数，防止恶意超大响应耗尽内存。
 * @param response Fetch 响应对象
 * @param maxBytes 允许读取的最大字节数
 * @returns
 */
async function readBodyWithByteLimit(response: Response, maxBytes: number): Promise<string> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`响应体积超过安全上限（${maxBytes} 字节）`);
    }
  }

  if (!response.body) {
    return await response.text();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`响应体积超过安全上限（${maxBytes} 字节）`);
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * 提取 URL 的简洁域名（移除 www. 前缀）。
 * @param rawUrl URL 字符串
 * @returns
 */
function getDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
}

/**
 * 创建零额外 API Key 的自主联网调研服务（封装 SearXNG 搜索、SSRF 安全网页抓取与连通性探活）。
 * @param deps 搜索服务地址与最外层网络边界依赖
 * @returns
 */
export function createResearchService(deps: ResearchServiceDeps) {
  const fetchFn = deps.fetchFn ?? fetch;
  const dnsLookupFn =
    deps.dnsLookupFn ?? ((hostname: string) => lookup(hostname, { all: true, verbatim: true }));
  const requestTimeoutMs = deps.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxResponseBytes = deps.maxResponseBytes ?? DEFAULT_MAX_BYTES;
  const maxExtractedChars = deps.maxExtractedChars ?? DEFAULT_MAX_CHARS;
  const maxRedirects = deps.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const baseUrl = deps.searxngBaseUrl.replace(/\/+$/, '');

  const makeTimeoutSignal = (parent?: AbortSignal): AbortSignal => {
    const timeoutSignal = AbortSignal.timeout(requestTimeoutMs);
    if (!parent) return timeoutSignal;
    return AbortSignal.any([parent, timeoutSignal]);
  };

  return {
    /**
     * 探测自托管 SearXNG 服务连通性与延迟（不影响核心存储健康状态判定）。
     * @returns
     */
    async probeSearxng(): Promise<ServiceHealth> {
      const start = performance.now();
      try {
        const res = await fetchFn(`${baseUrl}/search?q=ping&format=json`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(Math.min(requestTimeoutMs, 3_000)),
        });
        const latencyMs = Math.round(performance.now() - start);
        if (!res.ok) {
          return { ok: false, latencyMs, error: `HTTP ${res.status}` };
        }
        return { ok: true, latencyMs };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - start),
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },

    /**
     * 通过自托管 SearXNG JSON 接口执行关键词去重搜索；服务不可达时返回结构化软失败。
     * @param query 搜索关键词
     * @param options 结果数量上限与中止信号
     * @returns
     */
    async webSearch(
      query: string,
      options?: { maxResults?: number; signal?: AbortSignal },
    ): Promise<WebSearchResponse> {
      const trimmed = query.trim();
      if (!trimmed) {
        return { ok: false, query: trimmed, results: [], error: '搜索关键词不能为空' };
      }

      const limit = Math.min(Math.max(options?.maxResults ?? 6, 1), MAX_SEARCH_RESULTS);
      const searchUrl = `${baseUrl}/search?q=${encodeURIComponent(trimmed)}&format=json`;

      try {
        const res = await fetchFn(searchUrl, {
          headers: { Accept: 'application/json', 'User-Agent': 'WarmTutor-Research/1.0' },
          signal: makeTimeoutSignal(options?.signal),
        });

        if (!res.ok) {
          return {
            ok: false,
            query: trimmed,
            results: [],
            error: `SearXNG 返回 HTTP ${res.status}，已跳过本次联网检索`,
          };
        }

        const data = (await res.json()) as {
          results?: Array<{ title?: unknown; url?: unknown; content?: unknown }>;
        };
        const rawResults = Array.isArray(data.results) ? data.results : [];
        const seenUrls = new Set<string>();
        const seenDomains = new Set<string>();
        const results: WebSearchResultItem[] = [];

        for (const item of rawResults) {
          const url = typeof item.url === 'string' ? item.url.trim() : '';
          const title = typeof item.title === 'string' ? item.title.trim() : '';
          if (!url || !title || seenUrls.has(url)) continue;
          let parsed: URL;
          try {
            parsed = new URL(url);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
          } catch {
            continue;
          }

          const domain = parsed.hostname.replace(/^www\./, '').toLowerCase();
          if (isLowQualityDomain(domain)) continue;

          // 按域名去重（每域名最多保留 1 条高优结果；本地集成测试回环 stub 除外）
          const isTestLoopbackHost =
            deps.allowLoopbackForTests &&
            (domain === '127.0.0.1' || domain === 'localhost' || domain === '::1');
          if (!isTestLoopbackHost && seenDomains.has(domain)) continue;

          seenUrls.add(url);
          if (!isTestLoopbackHost) {
            seenDomains.add(domain);
          }
          const snippet =
            typeof item.content === 'string'
              ? decodeHtmlEntities(item.content.replace(/<[^>]+>/g, ''))
                  .trim()
                  .slice(0, 280)
              : '';
          results.push({
            title,
            url,
            domain,
            snippet,
          });
          if (results.length >= limit) break;
        }

        return { ok: true, query: trimmed, results };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          query: trimmed,
          results: [],
          error: `联网搜索不可用（已优雅降级）：${msg}`,
        };
      }
    },

    /**
     * 安全抓取网页正文并清洗为紧凑 Markdown/纯文本；执行完整 SSRF 校验、重定向校验、超时与体积上限。
     * @param rawUrl 目标网页 URL
     * @param options 可选中止信号与字符截断上限
     * @returns
     */
    async fetchWebpage(
      rawUrl: string,
      options?: { signal?: AbortSignal; maxChars?: number },
    ): Promise<WebpageFetchResponse> {
      let currentUrl = rawUrl.trim();
      const charLimit = options?.maxChars ?? maxExtractedChars;

      for (let hop = 0; hop <= maxRedirects; hop += 1) {
        const check = await validateSafePublicUrl(
          currentUrl,
          dnsLookupFn,
          deps.allowLoopbackForTests,
        );
        if (!check.ok) {
          return {
            ok: false,
            url: currentUrl,
            domain: getDomain(currentUrl),
            title: '',
            content: '',
            truncated: false,
            error: check.error,
          };
        }

        try {
          const res = await fetchFn(check.url.toString(), {
            redirect: 'manual',
            headers: {
              Accept: 'text/html,text/plain,text/markdown;q=0.9,*/*;q=0.5',
              'User-Agent': 'WarmTutor-Research/1.0',
            },
            signal: makeTimeoutSignal(options?.signal),
          });

          if (res.status >= 300 && res.status < 400) {
            const location = res.headers.get('location');
            if (!location) {
              return {
                ok: false,
                url: currentUrl,
                domain: getDomain(currentUrl),
                title: '',
                content: '',
                truncated: false,
                error: `重定向响应缺少 Location（HTTP ${res.status}）`,
              };
            }
            if (hop === maxRedirects) {
              return {
                ok: false,
                url: currentUrl,
                domain: getDomain(currentUrl),
                title: '',
                content: '',
                truncated: false,
                error: `超过最大重定向次数上限（${maxRedirects} 次）`,
              };
            }
            currentUrl = new URL(location, check.url).toString();
            continue;
          }

          if (!res.ok) {
            return {
              ok: false,
              url: check.url.toString(),
              domain: getDomain(check.url.toString()),
              title: '',
              content: '',
              truncated: false,
              error: `目标网页返回 HTTP ${res.status}，已跳过该来源`,
            };
          }

          const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
          if (
            contentType &&
            !contentType.includes('text/') &&
            !contentType.includes('json') &&
            !contentType.includes('xml')
          ) {
            return {
              ok: false,
              url: check.url.toString(),
              domain: getDomain(check.url.toString()),
              title: '',
              content: '',
              truncated: false,
              error: `不支持的非文本内容类型：${contentType}`,
            };
          }

          const rawBody = await readBodyWithByteLimit(res, maxResponseBytes);
          const isHtml =
            contentType.includes('html') || (!contentType && /<html|<body|<p/i.test(rawBody));
          const extracted = isHtml
            ? extractReadableTextFromHtml(rawBody, charLimit)
            : {
                title: '',
                content:
                  rawBody.length > charLimit
                    ? `${rawBody.slice(0, charLimit).trimEnd()}\n…（正文已按长度上限截断）`
                    : rawBody.trim(),
                truncated: rawBody.length > charLimit,
              };

          return {
            ok: true,
            url: check.url.toString(),
            domain: getDomain(check.url.toString()),
            title: extracted.title || getDomain(check.url.toString()),
            content: extracted.content,
            truncated: extracted.truncated,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            ok: false,
            url: currentUrl,
            domain: getDomain(currentUrl),
            title: '',
            content: '',
            truncated: false,
            error: `网页抓取失败（已优雅降级）：${msg}`,
          };
        }
      }

      return {
        ok: false,
        url: currentUrl,
        domain: getDomain(currentUrl),
        title: '',
        content: '',
        truncated: false,
        error: '网页抓取中止',
      };
    },
  };
}

/** 自主联网调研服务实例类型 */
export type ResearchService = ReturnType<typeof createResearchService>;
