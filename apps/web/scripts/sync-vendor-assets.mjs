import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const currentDir = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(currentDir, '..');
const nodeModulesDir = resolve(webRoot, 'node_modules');
const vendorOutDir = resolve(webRoot, 'public', 'vendor');

function ensureCopy(src, dest) {
  if (!existsSync(src)) {
    throw new Error(`[sync-vendor-assets] Missing source asset: ${src}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true, force: true });
}

// 1. KaTeX (JS + CSS + fonts for fully offline math rendering)
ensureCopy(
  resolve(nodeModulesDir, 'katex/dist/katex.min.js'),
  resolve(vendorOutDir, 'katex/katex.min.js'),
);
ensureCopy(
  resolve(nodeModulesDir, 'katex/dist/katex.min.css'),
  resolve(vendorOutDir, 'katex/katex.min.css'),
);
ensureCopy(resolve(nodeModulesDir, 'katex/dist/fonts'), resolve(vendorOutDir, 'katex/fonts'));

// 2. Mermaid (offline diagram rendering)
ensureCopy(
  resolve(nodeModulesDir, 'mermaid/dist/mermaid.min.js'),
  resolve(vendorOutDir, 'mermaid/mermaid.min.js'),
);

// 3. Chart.js (offline chart rendering)
ensureCopy(
  resolve(nodeModulesDir, 'chart.js/dist/chart.umd.min.js'),
  resolve(vendorOutDir, 'chartjs/chart.umd.min.js'),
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
  outfile: resolve(vendorOutDir, 'three/three.min.js'),
});

console.log(`[sync-vendor-assets] Offline sandbox assets synced to ${vendorOutDir}`);
