import { createHash } from 'node:crypto';
import type { SourceSymbol, SourceSymbolsResponse } from '@code-tutor/shared';
import ts from 'typescript';
import type { RedisClient } from '../redis/client.js';

const AST_CACHE_PREFIX = 'codetutor:ast:v1:';
const AST_CACHE_TTL_SECONDS = 1800;

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const modifiers = ts.getModifiers(node);
  return Boolean(modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword));
}

function getLineSpan(sourceFile: ts.SourceFile, node: ts.Node): { line: number; endLine: number } {
  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd());
  return {
    line: start.line + 1,
    endLine: Math.max(start.line + 1, end.line + 1),
  };
}

function getScriptKind(language: string): ts.ScriptKind {
  switch (language) {
    case 'tsx':
      return ts.ScriptKind.TSX;
    case 'jsx':
      return ts.ScriptKind.JSX;
    case 'javascript':
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS;
  }
}

/**
 * 使用 TypeScript Compiler API 解析 TS/TSX/JS/JSX 文件并提取结构化符号大纲。
 * @param filePath 相对文件路径
 * @param content 文件完整文本内容
 * @param language 识别出的语言类型
 * @returns
 */
function extractTypeScriptSymbols(
  filePath: string,
  content: string,
  language: string,
): SourceSymbol[] {
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(language),
  );
  const symbols: SourceSymbol[] = [];

  function visit(node: ts.Node, containerName?: string): void {
    if (ts.isFunctionDeclaration(node) && node.name) {
      const span = getLineSpan(sourceFile, node);
      const params = node.parameters.map((p) => p.getText(sourceFile)).join(', ');
      symbols.push({
        name: node.name.text,
        kind: 'function',
        line: span.line,
        endLine: span.endLine,
        exported: hasExportModifier(node),
        signature: `function ${node.name.text}(${params})`,
      });
    } else if (ts.isClassDeclaration(node) && node.name) {
      const span = getLineSpan(sourceFile, node);
      const className = node.name.text;
      symbols.push({
        name: className,
        kind: 'class',
        line: span.line,
        endLine: span.endLine,
        exported: hasExportModifier(node),
        signature: `class ${className}`,
      });
      for (const member of node.members) {
        if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
          const mSpan = getLineSpan(sourceFile, member);
          const params = member.parameters.map((p) => p.getText(sourceFile)).join(', ');
          symbols.push({
            name: `${className}.${member.name.text}`,
            kind: 'method',
            line: mSpan.line,
            endLine: mSpan.endLine,
            exported: hasExportModifier(node),
            signature: `${member.name.text}(${params})`,
          });
        }
      }
      return;
    } else if (ts.isInterfaceDeclaration(node)) {
      const span = getLineSpan(sourceFile, node);
      symbols.push({
        name: node.name.text,
        kind: 'interface',
        line: span.line,
        endLine: span.endLine,
        exported: hasExportModifier(node),
        signature: `interface ${node.name.text}`,
      });
    } else if (ts.isTypeAliasDeclaration(node)) {
      const span = getLineSpan(sourceFile, node);
      symbols.push({
        name: node.name.text,
        kind: 'type',
        line: span.line,
        endLine: span.endLine,
        exported: hasExportModifier(node),
        signature: `type ${node.name.text}`,
      });
    } else if (ts.isEnumDeclaration(node)) {
      const span = getLineSpan(sourceFile, node);
      symbols.push({
        name: node.name.text,
        kind: 'enum',
        line: span.line,
        endLine: span.endLine,
        exported: hasExportModifier(node),
        signature: `enum ${node.name.text}`,
      });
    } else if (ts.isVariableStatement(node) && !containerName) {
      const exported = hasExportModifier(node);
      for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const init = decl.initializer;
        const isCallable = init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init));
        if (isCallable || exported) {
          const span = getLineSpan(sourceFile, decl);
          symbols.push({
            name: decl.name.text,
            kind: isCallable ? 'function' : 'variable',
            line: span.line,
            endLine: span.endLine,
            exported,
            signature: `${exported ? 'export ' : ''}const ${decl.name.text}`,
          });
        }
      }
    }

    ts.forEachChild(node, (child) => visit(child, containerName));
  }

  visit(sourceFile);
  return symbols;
}

function extractFallbackSymbols(content: string, language: string): SourceSymbol[] {
  const lines = content.split(/\r?\n/);
  const symbols: SourceSymbol[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lineNumber = i + 1;

    if (language === 'markdown') {
      const heading = line.match(/^(#{1,4})\s+(.+?)\s*$/);
      if (heading?.[2]) {
        symbols.push({
          name: heading[2],
          kind: 'heading',
          line: lineNumber,
          endLine: lineNumber,
          exported: true,
          signature: `${heading[1]} ${heading[2]}`,
        });
      }
    } else if (language === 'python') {
      const pyClass = line.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)/);
      const pyFn = line.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*(\([^)]*\))/);
      if (pyClass?.[1]) {
        symbols.push({
          name: pyClass[1],
          kind: 'class',
          line: lineNumber,
          endLine: lineNumber,
          exported: !pyClass[1].startsWith('_'),
          signature: `class ${pyClass[1]}`,
        });
      } else if (pyFn?.[1]) {
        symbols.push({
          name: pyFn[1],
          kind: 'function',
          line: lineNumber,
          endLine: lineNumber,
          exported: !pyFn[1].startsWith('_'),
          signature: `def ${pyFn[1]}${pyFn[2] ?? '()'}`,
        });
      }
    } else if (language === 'go') {
      const goFn = line.match(/^func\s+(?:\([^)]+\)\s+)?([A-Za-z_][A-Za-z0-9_]*)/);
      const goType = line.match(/^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)/);
      if (goFn?.[1]) {
        symbols.push({
          name: goFn[1],
          kind: 'function',
          line: lineNumber,
          endLine: lineNumber,
          exported: /^[A-Z]/.test(goFn[1]),
          signature: line.trim(),
        });
      } else if (goType?.[1]) {
        symbols.push({
          name: goType[1],
          kind: goType[2] === 'interface' ? 'interface' : 'type',
          line: lineNumber,
          endLine: lineNumber,
          exported: /^[A-Z]/.test(goType[1]),
          signature: `type ${goType[1]} ${goType[2]}`,
        });
      }
    } else if (language === 'rust') {
      const rsFn = line.match(/^(pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/);
      const rsStruct = line.match(/^(pub\s+)?(struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (rsFn?.[2]) {
        symbols.push({
          name: rsFn[2],
          kind: 'function',
          line: lineNumber,
          endLine: lineNumber,
          exported: Boolean(rsFn[1]),
          signature: line.trim(),
        });
      } else if (rsStruct?.[3]) {
        symbols.push({
          name: rsStruct[3],
          kind: rsStruct[2] === 'enum' ? 'enum' : rsStruct[2] === 'trait' ? 'interface' : 'type',
          line: lineNumber,
          endLine: lineNumber,
          exported: Boolean(rsStruct[1]),
          signature: `${rsStruct[2]} ${rsStruct[3]}`,
        });
      }
    }
  }

  return symbols;
}

/**
 * 纯函数提取源码文件的 AST / 结构化符号大纲（TS/JS 走 TypeScript Compiler API）。
 * @param filePath 相对文件路径
 * @param content 源码文本内容
 * @param language 编程语言标识
 * @returns
 */
export function extractSourceSymbols(
  filePath: string,
  content: string,
  language: string,
): SourceSymbol[] {
  if (
    language === 'typescript' ||
    language === 'tsx' ||
    language === 'javascript' ||
    language === 'jsx'
  ) {
    return extractTypeScriptSymbols(filePath, content, language);
  }
  return extractFallbackSymbols(content, language);
}

/**
 * 创建带 Redis 内容哈希缓存的 AST 符号大纲解析服务。
 * 缓存键包含文件内容 SHA-256 哈希，文件内容变更时天然自动失效。
 * @param redis Redis 客户端实例
 * @param ttlSeconds 缓存过期时间（秒，默认 1800）
 * @returns
 */
export function createAstOutlineService(redis: RedisClient, ttlSeconds = AST_CACHE_TTL_SECONDS) {
  async function ensureConnected(): Promise<void> {
    if (redis.client.status === 'wait') {
      await redis.client.connect();
    }
  }

  return {
    /**
     * 获取源码文件的 AST 符号大纲，优先命中 Redis 缓存并在未命中时解析回填。
     * @param input 工作区 ID、相对路径、源码正文与语言
     * @returns
     */
    async getOutline(input: {
      workspaceId: string;
      path: string;
      content: string;
      language: string;
    }): Promise<SourceSymbolsResponse> {
      const contentHash = createHash('sha256').update(input.content).digest('hex').slice(0, 24);
      const cacheKey = `${AST_CACHE_PREFIX}${input.workspaceId}:${input.path}:${contentHash}`;

      try {
        await ensureConnected();
        const cachedRaw = await redis.client.get(cacheKey);
        if (cachedRaw) {
          const symbols = JSON.parse(cachedRaw) as SourceSymbol[];
          return {
            path: input.path,
            language: input.language,
            cached: true,
            symbols,
          };
        }
      } catch {
        // Fallback to direct AST parsing if Redis read temporarily fails.
      }

      const symbols = extractSourceSymbols(input.path, input.content, input.language);

      try {
        await ensureConnected();
        await redis.client.set(cacheKey, JSON.stringify(symbols), 'EX', ttlSeconds);
      } catch {
        // Ignore Redis write error; still return accurate AST symbols.
      }

      return {
        path: input.path,
        language: input.language,
        cached: false,
        symbols,
      };
    },
  };
}

/** 带 Redis 缓存的 AST 符号大纲服务类型 */
export type AstOutlineService = ReturnType<typeof createAstOutlineService>;
