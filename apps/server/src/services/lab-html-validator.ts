import vm from 'node:vm';
import type { StopReason } from '@earendil-works/pi-ai';
import { isIncompletePiStopReason } from '../agent/pi-stop-reason.js';

/** 交互式课件 HTML 强校验选项 */
export interface ValidateLabHtmlOptions {
  /** 模型流式结束原因（`length`、`pending`、`deferred` 等未完成原因立即判定输出不完整） */
  stopReason?: StopReason;
}

/** 交互式课件 HTML 严格提取与强校验结果 */
export type LabHtmlValidationResult =
  | {
      /** 校验是否通过 */
      ok: true;
      /** 清洗后可直接渲染进安全沙箱的纯净单文件 HTML */
      html: string;
    }
  | {
      /** 校验是否通过 */
      ok: false;
      /** 具体违规原因清单（用于自动定向修正重试与可读失败提示） */
      errors: string[];
    };

const EXTERNAL_RESOURCE_URL_RE = /^(?:https?:)?\/\//i;
const CLASSIC_JS_TYPES = new Set([
  '',
  'text/javascript',
  'application/javascript',
  'text/ecmascript',
]);
/** 内联脚本中指向外部模块的 ESM 静态导入、再导出与动态导入写法（兼容紧凑无空格语法） */
const EXTERNAL_ESM_IMPORT_PATTERNS: RegExp[] = [
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\s*[\w*{}\s,$]+?\bfrom\s*["']([^"']+)["']/g,
  /\bexport\s*[\w*{}\s,$]+?\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g,
];

/**
 * 收集内联脚本中注释与字符串字面量占据的字符区间，避免把字符串/注释里的示例代码误判为 import。
 * @param code 内联脚本源码
 * @returns
 */
function collectJsIgnoredRanges(code: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let index = 0;
  while (index < code.length) {
    const char = code[index];
    const next = code[index + 1];
    if (char === '/' && next === '/') {
      const start = index;
      index += 2;
      while (index < code.length && code[index] !== '\n' && code[index] !== '\r') index += 1;
      ranges.push([start, index]);
      continue;
    }
    if (char === '/' && next === '*') {
      const start = index;
      index += 2;
      while (index < code.length && !(code[index] === '*' && code[index + 1] === '/')) {
        index += 1;
      }
      index = Math.min(code.length, index + 2);
      ranges.push([start, index]);
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      const quote = char;
      const start = index;
      index += 1;
      while (index < code.length) {
        if (code[index] === '\\') {
          index += 2;
          continue;
        }
        if (code[index] === quote) {
          index += 1;
          break;
        }
        index += 1;
      }
      ranges.push([start, index]);
      continue;
    }
    index += 1;
  }
  return ranges;
}

/**
 * 去除字符串开头与结尾的空白、BOM 与合法 HTML 注释，便于判断是否混杂自然语言废话。
 * @param input 待裁剪的 HTML 文本
 * @returns
 */
function stripEdgeHtmlComments(input: string): string {
  let current = input.replace(/^\uFEFF/, '').trim();
  while (current.startsWith('<!--')) {
    const endIdx = current.indexOf('-->');
    if (endIdx < 0) break;
    current = current.slice(endIdx + 3).trim();
  }
  while (current.endsWith('-->')) {
    const startIdx = current.lastIndexOf('<!--');
    if (startIdx < 0) break;
    current = current.slice(0, startIdx).trim();
  }
  return current;
}

/**
 * 判断提取出的标签集合中某对非自闭合标签的开闭数量是否一致。
 * @param html 待检查 HTML 片段
 * @param tag 标签名称（如 `style` 或 `script`）
 * @returns 开标签数与闭标签数
 */
function countTagPairs(html: string, tag: 'style' | 'script'): { open: number; close: number } {
  const openRe = new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'gi');
  const closeRe = new RegExp(`</${tag}\\s*>`, 'gi');
  let open = 0;
  for (const match of html.matchAll(openRe)) {
    const rawTag = match[0];
    if (!rawTag.trimEnd().endsWith('/>')) {
      open += 1;
    }
  }
  const close = Array.from(html.matchAll(closeRe)).length;
  return { open, close };
}

/**
 * 对交互式课件单文件 HTML 执行严格提取与静态强校验：
 * 1. 检测未完成结束原因（`length` 截断及其他 `pending`/`deferred`/`error`/`aborted`）；
 * 2. 仅允许剥离外层完整闭合的单一代码围栏，拒绝围栏外自然语言废话、未闭合围栏或残留反引号；
 * 3. 校验完整闭合 HTML 结构（`<html>...</html>`、`<body>...</body>` 非空主体及成对 `<style>`/`<script>`）；
 * 4. 拦截指向 `http://`、`https://` 或 `//` 的外部 `<script src>`、`<link href>` 与内联 ESM `import`（静态/动态）；
 * 5. 使用 `node:vm` 对经典内联 `<script>` 执行仅编译不执行的静态语法预检。
 * 遵循「兜底不拦截」原则：绝不因 CSS 色值或样式声明触发校验失败。
 * @param raw 模型原始输出文本
 * @param options 模型结束原因等附加元信息
 * @returns 校验通过时返回纯净 HTML，失败时返回具体违规清单
 */
export function validateAndExtractLabHtml(
  raw: string,
  options?: ValidateLabHtmlOptions,
): LabHtmlValidationResult {
  const errors: string[] = [];

  const stopReason = options?.stopReason;
  if (stopReason === 'length') {
    errors.push('模型输出因达到长度上限被截断（stopReason=length），HTML 代码不完整');
  } else if (isIncompletePiStopReason(stopReason)) {
    errors.push(`模型输出未完整结束（stopReason=${stopReason}），HTML 代码可能不完整`);
  }

  const trimmed = raw.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    errors.push('模型输出为空，未返回 HTML 源码');
    return { ok: false, errors };
  }

  let candidate = trimmed;

  // 1. 严格处理 Markdown 代码围栏：只允许整段回复恰好是一个完整闭合围栏
  if (trimmed.includes('```')) {
    const anchoredFence = trimmed.match(/^```(?:html|htm)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i);
    if (!anchoredFence || anchoredFence[1] === undefined) {
      errors.push(
        '检测到未闭合的 Markdown 代码围栏，或围栏外夹杂前导/尾随说明文字；必须仅输出完整单文件 HTML',
      );
      return { ok: false, errors };
    }
    candidate = anchoredFence[1].trim();
    if (candidate.includes('```')) {
      errors.push('提取出的 HTML 中仍残留 Markdown 反引号（```），禁止夹杂多余代码块或说明文本');
      return { ok: false, errors };
    }
  }

  if (candidate.length < 30) {
    errors.push('生成的 HTML 内容过短，不是完整的交互式课件文档');
  }

  // 2. 校验开头与结尾无前导/尾随非 HTML 废话
  const edgeTrimmed = stripEdgeHtmlComments(candidate);
  if (!/^(?:<!doctype\s+html\b|<html\b)/i.test(edgeTrimmed)) {
    errors.push('输出开头包含非 HTML 文本或缺少根标签，必须以 <!DOCTYPE html> 或 <html> 开头');
  }
  if (!/<\/html\s*>$/i.test(edgeTrimmed)) {
    errors.push('输出结尾缺少闭合的 </html> 标签，或尾部夹杂了说明文字');
  }

  // 3. 校验文档完整闭合结构（html / body / 非空 body / script & style 配对）
  if (!/<html\b[^>]*>/i.test(candidate) || !/<\/html\s*>/i.test(candidate)) {
    errors.push('HTML 缺少完整的 <html>...</html> 文档根结构');
  }

  const bodyMatch = candidate.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i);
  if (!bodyMatch) {
    errors.push('HTML 缺少完整的 <body>...</body> 主体结构');
  } else {
    const visibleBody = bodyMatch[1]!.replace(/<!--[\s\S]*?-->/g, '').trim();
    if (visibleBody.length === 0) {
      errors.push('HTML 的 <body> 主体为空，缺少可视化元素或交互控件');
    }
  }

  // 先剔除 HTML 注释再统计 script/style 标签配对，避免注释内的示例标签误报
  const withoutComments = candidate.replace(/<!--[\s\S]*?-->/g, '');
  const scriptCounts = countTagPairs(withoutComments, 'script');
  if (scriptCounts.open !== scriptCounts.close) {
    errors.push(
      `<script> 标签未成对闭合（开标签 ${scriptCounts.open} 个，闭标签 ${scriptCounts.close} 个）`,
    );
  }

  // 剥离完整 script 内容后再统计 style 配对，防止 JS 字符串中的 <style> 造成误报
  const withoutScripts = withoutComments.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
  const styleCounts = countTagPairs(withoutScripts, 'style');
  if (styleCounts.open !== styleCounts.close) {
    errors.push(
      `<style> 标签未成对闭合（开标签 ${styleCounts.open} 个，闭标签 ${styleCounts.close} 个）`,
    );
  }

  // 4. 拦截外部 CDN 脚本与样式链接（http://、https://、协议相对 //）
  const externalScriptRe = /<script\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;
  for (const match of withoutComments.matchAll(externalScriptRe)) {
    const url = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (EXTERNAL_RESOURCE_URL_RE.test(url)) {
      errors.push(
        `禁止引用外部 CDN 脚本链接（${url}）；window.katex、window.mermaid、window.Chart 与 window.THREE（含 OrbitControls、CSS2DRenderer、CSS2DObject）已由沙箱离线按需注入`,
      );
    }
  }

  const externalLinkRe = /<link\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;
  for (const match of withoutScripts.matchAll(externalLinkRe)) {
    const url = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (EXTERNAL_RESOURCE_URL_RE.test(url)) {
      errors.push(
        `禁止引用外部 CDN 样式或资源链接（${url}），请使用内联 <style> 与宿主 --ct-* 变量；3D 运行库 window.THREE（含 OrbitControls、CSS2DRenderer、CSS2DObject）已由沙箱离线按需注入`,
      );
    }
  }

  // 5. 内联经典 <script> 静态编译语法预检（仅编译不执行，提前拦截 SyntaxError）
  if (scriptCounts.open === scriptCounts.close) {
    const scriptBlockRe = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    const externalImportUrls = new Set<string>();
    let scriptIdx = 0;
    for (const match of withoutComments.matchAll(scriptBlockRe)) {
      const attrs = match[1] ?? '';
      const code = match[2] ?? '';
      if (/\bsrc\s*=/i.test(attrs)) continue;

      // 内联脚本不得通过 ESM 静态 import / 动态 import() 拉取外部模块
      const ignoredRanges = collectJsIgnoredRanges(code);
      for (const importPattern of EXTERNAL_ESM_IMPORT_PATTERNS) {
        for (const importMatch of code.matchAll(importPattern)) {
          const matchIndex = importMatch.index ?? -1;
          const insideStringOrComment =
            matchIndex >= 0 &&
            ignoredRanges.some(([start, end]) => matchIndex >= start && matchIndex < end);
          if (insideStringOrComment) continue;
          const url = (importMatch[1] ?? '').trim();
          if (url && EXTERNAL_RESOURCE_URL_RE.test(url)) {
            externalImportUrls.add(url);
          }
        }
      }

      const typeMatch = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawType = (typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3] ?? '')
        .trim()
        .toLowerCase();
      if (!CLASSIC_JS_TYPES.has(rawType)) continue;

      scriptIdx += 1;
      const trimmedCode = code.trim();
      if (!trimmedCode) continue;

      try {
        // 仅编译校验语法，绝不执行课件脚本
        // eslint-disable-next-line no-new
        new vm.Script(trimmedCode, { filename: `lab-inline-script-${scriptIdx}.js` });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`第 ${scriptIdx} 个内联 <script> 存在 JavaScript 语法错误：${msg}`);
      }
    }

    for (const url of externalImportUrls) {
      errors.push(
        `禁止在内联 <script> 中导入外部 ESM 模块（${url}）；window.THREE（含 OrbitControls、CSS2DRenderer、CSS2DObject）已由沙箱离线按需注入，请改用经典全局 API`,
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, html: candidate };
}
