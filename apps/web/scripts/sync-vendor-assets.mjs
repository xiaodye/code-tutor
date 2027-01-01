import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const currentDir = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(currentDir, '..');
const nodeModulesDir = resolve(webRoot, 'node_modules');
const vendorOutDir = resolve(webRoot, 'public', 'vendor');
const vendorStagingDir = resolve(nodeModulesDir, '.cache', 'warm-tutor-vendor');
const vendorManifestPath = resolve(webRoot, 'src', 'sandbox', 'vendor-manifest.ts');

function ensureCopy(src, dest) {
  if (!existsSync(src)) {
    throw new Error(`[sync-vendor-assets] Missing source asset: ${src}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true, force: true });
}

/**
 * 计算目录内容的稳定摘要（相对路径 + 文件内容），用于生成内容寻址的 vendor 路径。
 * @param directory 待计算目录
 * @returns
 */
function hashDirectory(directory) {
  const hash = createHash('sha256');

  function visit(currentDirectory) {
    const entries = readdirSync(currentDirectory, { withFileTypes: true }).toSorted((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      const fullPath = resolve(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
      } else if (entry.isFile()) {
        hash.update(relative(directory, fullPath).split(sep).join('/'));
        hash.update('\0');
        hash.update(readFileSync(fullPath));
        hash.update('\0');
      }
    }
  }

  visit(directory);
  return hash.digest('hex').slice(0, 12);
}

rmSync(vendorStagingDir, { recursive: true, force: true });
mkdirSync(vendorStagingDir, { recursive: true });

try {
  // 1. KaTeX (JS + CSS + fonts for fully offline math rendering)
  ensureCopy(
    resolve(nodeModulesDir, 'katex/dist/katex.min.js'),
    resolve(vendorStagingDir, 'katex/katex.min.js'),
  );
  ensureCopy(
    resolve(nodeModulesDir, 'katex/dist/katex.min.css'),
    resolve(vendorStagingDir, 'katex/katex.min.css'),
  );
  ensureCopy(resolve(nodeModulesDir, 'katex/dist/fonts'), resolve(vendorStagingDir, 'katex/fonts'));

  // 2. Mermaid (offline diagram rendering)
  ensureCopy(
    resolve(nodeModulesDir, 'mermaid/dist/mermaid.min.js'),
    resolve(vendorStagingDir, 'mermaid/mermaid.min.js'),
  );

  // 3. Chart.js (offline chart rendering)
  ensureCopy(
    resolve(nodeModulesDir, 'chart.js/dist/chart.umd.min.js'),
    resolve(vendorStagingDir, 'chartjs/chart.umd.min.js'),
  );

  // 4. Three.js 核心 + OrbitControls + CSS2DRenderer/CSS2DObject（单文件压缩经典脚本，暴露 window.THREE）
  await build({
    entryPoints: [resolve(currentDir, 'three-vendor-entry.js')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    legalComments: 'none',
    outfile: resolve(vendorStagingDir, 'three/three.min.js'),
  });

  const revisions = {
    katex: hashDirectory(resolve(vendorStagingDir, 'katex')),
    mermaid: hashDirectory(resolve(vendorStagingDir, 'mermaid')),
    chartjs: hashDirectory(resolve(vendorStagingDir, 'chartjs')),
    three: hashDirectory(resolve(vendorStagingDir, 'three')),
  };

  rmSync(vendorOutDir, { recursive: true, force: true });
  for (const [library, revision] of Object.entries(revisions)) {
    const targetDir = resolve(vendorOutDir, library);
    mkdirSync(targetDir, { recursive: true });
    renameSync(resolve(vendorStagingDir, library), resolve(targetDir, revision));
  }

  writeFileSync(
    vendorManifestPath,
    [
      '// 此文件由 scripts/sync-vendor-assets.mjs 自动生成，请勿手动修改。',
      'export const VENDOR_REVISIONS = {',
      ...Object.entries(revisions).map(([library, revision]) => `  ${library}: '${revision}',`),
      '} as const;',
      '',
    ].join('\n'),
  );

  console.log(
    `[sync-vendor-assets] Offline sandbox assets synced to ${vendorOutDir} (${JSON.stringify(revisions)})`,
  );
} finally {
  rmSync(vendorStagingDir, { recursive: true, force: true });
}
