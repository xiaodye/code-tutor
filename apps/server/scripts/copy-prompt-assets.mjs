import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = join(packageRoot, 'src', 'agent', 'prompts');
const targetDir = join(packageRoot, 'dist', 'agent', 'prompts');

/**
 * 递归复制 Markdown 提示词，保留 dist 中已经编译出的 JavaScript 文件。
 * @param {string} from 源目录
 * @param {string} to 目标目录
 */
function copyMarkdown(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const sourcePath = join(from, entry.name);
    const targetPath = join(to, entry.name);
    if (entry.isDirectory()) {
      copyMarkdown(sourcePath, targetPath);
    } else if (entry.name.endsWith('.md')) {
      copyFileSync(sourcePath, targetPath);
    }
  }
}

copyMarkdown(sourceDir, targetDir);
