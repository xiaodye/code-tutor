import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type {
  MountLocalSourceInput,
  SourceFileContent,
  SourceSearchMatch,
  SourceSymbolsResponse,
  SourceTreeNode,
  SourceWorkspace,
} from '@code-tutor/shared';
import type { Ignore } from 'ignore';
import {
  WorkspaceNotFoundError,
  type SourceRepository,
} from '../repositories/source.repository.js';
import type { AstOutlineService } from './ast-outline.service.js';
import {
  MAX_SOURCE_FILE_BYTES,
  detectSourceLanguage,
  isWithinRoot,
  loadWorkspaceIgnoreFilter,
  readSafeTextFile,
  resolveSafeWorkspacePath,
} from './source-security.js';

const MAX_TREE_DEPTH = 6;
const MAX_TREE_FILES = 600;
const MAX_SEARCH_MATCHES = 80;

/** 当源码工作区尚未准备就绪（如正在克隆或克隆失败）时抛出的异常 */
export class WorkspaceNotReadyError extends Error {
  /** 机器可读错误码 */
  readonly code = 'WORKSPACE_NOT_READY';

  constructor(status: string) {
    super(`源码工作区尚未就绪（当前状态：${status}）。`);
    this.name = 'WorkspaceNotReadyError';
  }
}

/**
 * 递归遍历工作区受控目录，遵守 `.gitignore` 规则并跳过符号链接越界与超大文件。
 * @param realRoot 规范化后的工作区根目录
 * @param currentDir 当前遍历目录绝对路径
 * @param relativePrefix 当前相对根目录的 POSIX 路径前缀
 * @param ig 忽略规则过滤器
 * @param depth 当前递归深度
 * @param counter 已收集文件数共享计数器
 * @returns
 */
async function buildTreeRecursive(
  realRoot: string,
  currentDir: string,
  relativePrefix: string,
  ig: Ignore,
  depth: number,
  counter: { files: number },
): Promise<SourceTreeNode[]> {
  if (depth > MAX_TREE_DEPTH || counter.files >= MAX_TREE_FILES) {
    return [];
  }

  const entries = await readdir(currentDir, { withFileTypes: true });
  entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const nodes: SourceTreeNode[] = [];

  for (const entry of entries) {
    if (counter.files >= MAX_TREE_FILES) break;
    const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
    const checkPath = entry.isDirectory() ? `${relPath}/` : relPath;
    if (ig.ignores(checkPath) || ig.ignores(relPath)) continue;

    const fullPath = join(currentDir, entry.name);
    let realTarget: string;
    try {
      realTarget = await realpath(fullPath);
    } catch {
      continue;
    }
    if (!isWithinRoot(realRoot, realTarget)) {
      // Silently skip symlinks escaping outside the workspace root during tree listing
      continue;
    }

    if (entry.isDirectory()) {
      const children = await buildTreeRecursive(
        realRoot,
        realTarget,
        relPath,
        ig,
        depth + 1,
        counter,
      );
      nodes.push({
        name: entry.name,
        path: relPath,
        kind: 'directory',
        children,
      });
    } else if (entry.isFile()) {
      const info = await stat(realTarget).catch(() => null);
      if (!info || info.size > MAX_SOURCE_FILE_BYTES) continue;
      counter.files += 1;
      nodes.push({
        name: entry.name,
        path: relPath,
        kind: 'file',
        size: info.size,
        language: detectSourceLanguage(relPath),
      });
    }
  }

  return nodes;
}

/**
 * 统计工作区目录内符合过滤规则的可读文件数量。
 * @param rootPath 工作区根目录路径
 * @returns
 */
export async function countWorkspaceFiles(rootPath: string): Promise<number> {
  const realRoot = await realpath(rootPath);
  const ig = await loadWorkspaceIgnoreFilter(realRoot);
  const counter = { files: 0 };
  await buildTreeRecursive(realRoot, realRoot, '', ig, 0, counter);
  return counter.files;
}

/** 创建源码挂载、目录浏览、AST 大纲查询与关键词检索服务所需依赖 */
export interface SourceServiceDependencies {
  /** PostgreSQL 源码工作区仓储 */
  sourceRepo: SourceRepository;
  /** 带 Redis 缓存的 AST 符号大纲解析服务 */
  astOutline: AstOutlineService;
}

/**
 * 创建本地源码安全挂载与 AST 符号级代码导航服务。
 * @param deps 源码仓储与 AST 大纲服务
 * @returns
 */
export function createSourceService(deps: SourceServiceDependencies) {
  async function requireReadyWorkspace(
    workspaceId: string,
  ): Promise<SourceWorkspace & { rootPath: string }> {
    const workspace = await deps.sourceRepo.getWorkspaceById(workspaceId);
    if (!workspace) throw new WorkspaceNotFoundError(workspaceId);
    if (workspace.status !== 'ready' || !workspace.rootPath) {
      throw new WorkspaceNotReadyError(workspace.status);
    }
    return { ...workspace, rootPath: workspace.rootPath };
  }

  return {
    /**
     * 列出全部已挂载或正在导入的源码工作区。
     * @returns
     */
    async listWorkspaces(): Promise<SourceWorkspace[]> {
      return deps.sourceRepo.listWorkspaces();
    },

    /**
     * 按 ID 读取单个源码工作区元数据。
     * @param workspaceId 工作区 UUID
     * @returns
     */
    async getWorkspace(workspaceId: string): Promise<SourceWorkspace> {
      const workspace = await deps.sourceRepo.getWorkspaceById(workspaceId);
      if (!workspace) throw new WorkspaceNotFoundError(workspaceId);
      return workspace;
    },

    /**
     * 校验并挂载一个受控本地源码/Markdown 目录。
     * @param input 本地目录路径、可选显示名与会话绑定
     * @returns
     */
    async mountLocalDirectory(input: MountLocalSourceInput): Promise<SourceWorkspace> {
      const realRoot = await realpath(input.path.trim());
      const info = await stat(realRoot);
      if (!info.isDirectory()) {
        throw new Error(`挂载路径不是有效目录：${input.path}`);
      }
      const fileCount = await countWorkspaceFiles(realRoot);
      return deps.sourceRepo.createWorkspace({
        sessionId: input.sessionId ?? null,
        name: input.name?.trim() || basename(realRoot) || 'local-workspace',
        kind: 'local',
        rootPath: realRoot,
        status: 'ready',
        fileCount,
      });
    },

    /**
     * 获取工作区受控目录树（遵循 `.gitignore` 与安全边界）。
     * @param workspaceId 工作区 UUID
     * @param subPath 可选子目录相对路径
     * @returns
     */
    async getDirectoryTree(workspaceId: string, subPath = ''): Promise<SourceTreeNode[]> {
      const workspace = await requireReadyWorkspace(workspaceId);
      const { realRoot, realTarget, relativePosix } = await resolveSafeWorkspacePath(
        workspace.rootPath,
        subPath,
      );
      const ig = await loadWorkspaceIgnoreFilter(realRoot);
      const counter = { files: 0 };
      return buildTreeRecursive(realRoot, realTarget, relativePosix, ig, 0, counter);
    },

    /**
     * 提取目标源码文件的 AST 符号大纲并利用 Redis 缓存加速重复查询。
     * @param workspaceId 工作区 UUID
     * @param filePath 相对工作区根目录的文件路径
     * @returns
     */
    async getFileSymbols(workspaceId: string, filePath: string): Promise<SourceSymbolsResponse> {
      const workspace = await requireReadyWorkspace(workspaceId);
      const file = await readSafeTextFile(workspace.rootPath, filePath);
      return deps.astOutline.getOutline({
        workspaceId: workspace.id,
        path: file.relativePosix,
        content: file.content,
        language: file.language,
      });
    },

    /**
     * 按 1-based 行号区间安全读取工作区内的源码片段。
     * @param workspaceId 工作区 UUID
     * @param filePath 相对文件路径
     * @param startLine 起始行号（默认 1）
     * @param endLine 结束行号（默认读取完整文件，最多单次 400 行）
     * @returns
     */
    async readFileLines(
      workspaceId: string,
      filePath: string,
      startLine = 1,
      endLine?: number,
    ): Promise<SourceFileContent> {
      const workspace = await requireReadyWorkspace(workspaceId);
      const file = await readSafeTextFile(workspace.rootPath, filePath);
      const allLines = file.content.split(/\r?\n/);
      const totalLines = allLines.length;
      const safeStart = Math.max(1, Math.min(startLine, Math.max(1, totalLines)));
      const requestedEnd = endLine ?? Math.min(totalLines, safeStart + 399);
      const safeEnd = Math.max(safeStart, Math.min(requestedEnd, totalLines));

      const slice = allLines.slice(safeStart - 1, safeEnd);
      return {
        path: file.relativePosix,
        language: file.language,
        totalLines,
        startLine: safeStart,
        endLine: totalLines === 0 ? 0 : safeEnd,
        content: slice.join('\n'),
        lines: slice.map((text, idx) => ({
          lineNumber: safeStart + idx,
          text,
        })),
      };
    },

    /**
     * 在受控工作区允许访问的文本文件中执行关键词搜索（返回路径与精确行号）。
     * @param workspaceId 工作区 UUID
     * @param query 搜索关键词（不区分大小写）
     * @returns
     */
    async searchFiles(workspaceId: string, query: string): Promise<SourceSearchMatch[]> {
      const workspace = await requireReadyWorkspace(workspaceId);
      const needle = query.trim().toLowerCase();
      if (!needle) return [];

      const tree = await this.getDirectoryTree(workspaceId);
      const matches: SourceSearchMatch[] = [];

      async function walk(nodes: SourceTreeNode[]): Promise<void> {
        for (const node of nodes) {
          if (matches.length >= MAX_SEARCH_MATCHES) return;
          if (node.kind === 'directory' && node.children) {
            await walk(node.children);
          } else if (node.kind === 'file') {
            try {
              const file = await readSafeTextFile(workspace.rootPath, node.path);
              const lines = file.content.split(/\r?\n/);
              for (let i = 0; i < lines.length; i += 1) {
                const text = lines[i] ?? '';
                if (text.toLowerCase().includes(needle)) {
                  matches.push({
                    path: file.relativePosix,
                    lineNumber: i + 1,
                    text: text.trim().slice(0, 240),
                  });
                  if (matches.length >= MAX_SEARCH_MATCHES) return;
                }
              }
            } catch {
              // Skip binary or unreadable files cleanly.
            }
          }
        }
      }

      await walk(tree);
      return matches;
    },
  };
}

/** 源码工作区与 AST 导航服务实例类型 */
export type SourceService = ReturnType<typeof createSourceService>;
