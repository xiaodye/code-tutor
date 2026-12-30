import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import ignore, { type Ignore } from 'ignore';

/** 单文件允许读取的最大字节数上限（512 KB） */
export const MAX_SOURCE_FILE_BYTES = 512 * 1024;

const ALWAYS_IGNORED_PATTERNS = [
  '.git/',
  '.git',
  'node_modules/',
  'dist/',
  'build/',
  '.next/',
  '.tanstack/',
  'coverage/',
  '.DS_Store',
  '*.lockb',
];

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.wasm',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp3',
  '.mp4',
  '.mov',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.sqlite',
  '.db',
]);

/** 当源码路径试图突破工作区根目录边界（含路径穿越与符号链接越界）时抛出的安全异常 */
export class PathTraversalError extends Error {
  /** 机器可读安全错误码 */
  readonly code = 'PATH_TRAVERSAL_BLOCKED';

  constructor(message = '路径越界：拒绝访问工作区根目录之外的文件或符号链接。') {
    super(message);
    this.name = 'PathTraversalError';
  }
}

/** 当请求读取二进制文件或超出体积限制的超大文件时抛出的异常 */
export class UnsupportedSourceFileError extends Error {
  /** 机器可读错误码 */
  readonly code = 'UNSUPPORTED_SOURCE_FILE';

  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedSourceFileError';
  }
}

/**
 * 判断候选真实路径是否严格位于受控根目录内部（或恰好等于根目录）。
 * @param realRoot 规范化后的根目录真实路径
 * @param candidateReal 规范化后的目标真实路径
 * @returns
 */
export function isWithinRoot(realRoot: string, candidateReal: string): boolean {
  return candidateReal === realRoot || candidateReal.startsWith(realRoot + sep);
}

/**
 * 规范化并严格校验工作区内的相对路径，拦截 `..` 路径穿越、空字节注入与符号链接越界。
 * @param workspaceRoot 工作区根目录路径
 * @param requestedPath 请求访问的相对路径（为空或 `.` 时表示根目录）
 * @returns 规范化后的绝对路径与 POSIX 相对路径
 */
export async function resolveSafeWorkspacePath(
  workspaceRoot: string,
  requestedPath: string,
): Promise<{ realRoot: string; realTarget: string; relativePosix: string }> {
  if (requestedPath.includes('\0')) {
    throw new PathTraversalError('路径包含非法空字节。');
  }

  const realRoot = await realpath(workspaceRoot);
  const cleaned = requestedPath.trim() === '' ? '.' : requestedPath.trim();

  // 先做词法级越界拦截（即使目标文件尚不存在也能第一时间阻断）
  const lexicalTarget = resolve(realRoot, cleaned);
  if (!isWithinRoot(realRoot, lexicalTarget)) {
    throw new PathTraversalError(`拒绝访问工作区外部路径：${requestedPath}`);
  }

  // 再做符号链接解析校验，阻止工作区内的 symlink 指向工作区外敏感文件
  let realTarget: string;
  try {
    realTarget = await realpath(lexicalTarget);
  } catch (err) {
    // 若目标不存在，仍校验其父目录真实路径是否越界
    const parentReal = await realpath(dirname(lexicalTarget)).catch(() => null);
    if (!parentReal || !isWithinRoot(realRoot, parentReal)) {
      throw new PathTraversalError(`拒绝访问越界目录路径：${requestedPath}`);
    }
    throw err;
  }

  if (!isWithinRoot(realRoot, realTarget)) {
    throw new PathTraversalError(`检测到符号链接越界访问：${requestedPath}`);
  }

  const rel = relative(realRoot, realTarget).split(sep).join('/');
  return {
    realRoot,
    realTarget,
    relativePosix: rel,
  };
}

/**
 * 加载工作区根目录下的 `.gitignore` 与内置安全忽略规则，构建路径过滤器。
 * @param realRoot 规范化后的工作区根目录真实路径
 * @returns
 */
export async function loadWorkspaceIgnoreFilter(realRoot: string): Promise<Ignore> {
  const ig = ignore().add(ALWAYS_IGNORED_PATTERNS);
  try {
    const gitignorePath = resolve(realRoot, '.gitignore');
    const content = await readFile(gitignorePath, 'utf8');
    ig.add(content);
  } catch {
    // Workspace without .gitignore uses built-in safety ignore patterns.
  }
  return ig;
}

/**
 * 依据文件扩展名推断语法高亮与 AST 解析用的语言标识。
 * @param filePath 文件路径或文件名
 * @returns
 */
export function detectSourceLanguage(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  switch (ext) {
    case '.ts':
      return 'typescript';
    case '.tsx':
      return 'tsx';
    case '.js':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.jsx':
      return 'jsx';
    case '.md':
    case '.mdx':
      return 'markdown';
    case '.json':
      return 'json';
    case '.py':
      return 'python';
    case '.go':
      return 'go';
    case '.rs':
      return 'rust';
    case '.css':
      return 'css';
    case '.html':
      return 'html';
    case '.sql':
      return 'sql';
    case '.yml':
    case '.yaml':
      return 'yaml';
    default:
      return 'plaintext';
  }
}

/**
 * 检查二进制扩展名或前 8KB 缓冲区中的 NUL 字节，判断文件是否为二进制文件。
 * @param filePath 文件路径
 * @param sample 文件头部原始字节样本
 * @returns
 */
export function isBinaryFile(filePath: string, sample: Buffer): boolean {
  if (BINARY_EXTENSIONS.has(extname(filePath).toLowerCase())) {
    return true;
  }
  const probeLength = Math.min(sample.length, 8192);
  for (let i = 0; i < probeLength; i += 1) {
    if (sample[i] === 0) return true;
  }
  return false;
}

/**
 * 安全读取工作区内的文本源码文件，自动拦截越界、超大文件与二进制文件。
 * @param workspaceRoot 工作区根目录
 * @param requestedPath 相对路径
 * @returns
 */
export async function readSafeTextFile(
  workspaceRoot: string,
  requestedPath: string,
): Promise<{
  relativePosix: string;
  content: string;
  language: string;
  size: number;
}> {
  const { realTarget, relativePosix } = await resolveSafeWorkspacePath(
    workspaceRoot,
    requestedPath,
  );
  const info = await stat(realTarget);
  if (!info.isFile()) {
    throw new UnsupportedSourceFileError(`目标路径不是普通文件：${relativePosix}`);
  }
  if (info.size > MAX_SOURCE_FILE_BYTES) {
    throw new UnsupportedSourceFileError(
      `文件体积超出 512KB 安全读取限制（当前 ${Math.round(info.size / 1024)}KB）：${relativePosix}`,
    );
  }
  const buffer = await readFile(realTarget);
  if (isBinaryFile(realTarget, buffer)) {
    throw new UnsupportedSourceFileError(`跳过二进制文件：${relativePosix}`);
  }
  return {
    relativePosix,
    content: buffer.toString('utf8'),
    language: detectSourceLanguage(relativePosix),
    size: info.size,
  };
}
