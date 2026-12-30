/** 单行语法高亮分词片段 */
export interface SyntaxToken {
  /** 词法分类，用于映射主题配色类名 */
  kind: 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'type';
  /** 原始文本片段 */
  text: string;
}

const KEYWORDS = new Set([
  'import',
  'export',
  'from',
  'const',
  'let',
  'var',
  'function',
  'async',
  'await',
  'return',
  'if',
  'else',
  'for',
  'while',
  'switch',
  'case',
  'break',
  'continue',
  'try',
  'catch',
  'finally',
  'throw',
  'new',
  'class',
  'interface',
  'type',
  'enum',
  'extends',
  'implements',
  'public',
  'private',
  'protected',
  'readonly',
  'true',
  'false',
  'null',
  'undefined',
  'void',
  'def',
  'fn',
  'pub',
  'struct',
  'impl',
  'trait',
  'func',
  'package',
]);

const TOKEN_REGEX =
  /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Z][A-Za-z0-9_]*\b|\b[a-z_][A-Za-z0-9_]*\b)/g;

/**
 * 对单行源码执行轻量零依赖词法分词，供「源码对照」舞台离线语法高亮渲染。
 * @param line 单行源码文本
 * @param language 文件语言标识
 * @returns
 */
export function tokenizeCodeLine(line: string, language: string): SyntaxToken[] {
  if (!line) return [{ kind: 'plain', text: '' }];

  if (language === 'markdown') {
    if (/^#{1,6}\s/.test(line)) {
      return [{ kind: 'keyword', text: line }];
    }
    return [{ kind: 'plain', text: line }];
  }

  const tokens: SyntaxToken[] = [];
  let cursor = 0;

  for (const match of line.matchAll(TOKEN_REGEX)) {
    const idx = match.index ?? 0;
    const text = match[0];

    if (idx > cursor) {
      tokens.push({ kind: 'plain', text: line.slice(cursor, idx) });
    }

    if (text.startsWith('//') || (language === 'python' && text.startsWith('#'))) {
      tokens.push({ kind: 'comment', text });
    } else if (text.startsWith('"') || text.startsWith("'") || text.startsWith('`')) {
      tokens.push({ kind: 'string', text });
    } else if (/^\d/.test(text)) {
      tokens.push({ kind: 'number', text });
    } else if (KEYWORDS.has(text)) {
      tokens.push({ kind: 'keyword', text });
    } else if (/^[A-Z]/.test(text)) {
      tokens.push({ kind: 'type', text });
    } else {
      tokens.push({ kind: 'plain', text });
    }

    cursor = idx + text.length;
  }

  if (cursor < line.length) {
    tokens.push({ kind: 'plain', text: line.slice(cursor) });
  }

  return tokens;
}
