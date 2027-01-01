import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { devtools } from '@tanstack/devtools-vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';

function applyVendorCors(
  req: { url?: string },
  res: { setHeader: (name: string, value: string) => void },
  next: () => void,
) {
  if (req.url?.startsWith('/vendor/')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  next();
}

/**
 * Allows opaque-origin sandboxed iframes (sandbox="allow-scripts") to load
 * local KaTeX webfonts and static offline vendor bundles from /vendor/*.
 */
function vendorCorsPlugin(): Plugin {
  return {
    name: 'warm-tutor-vendor-cors',
    configureServer(server) {
      server.middlewares.use(applyVendorCors);
    },
    configurePreviewServer(server) {
      server.middlewares.use(applyVendorCors);
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const rootEnv = loadEnv(mode, resolve(import.meta.dirname, '../..'), '');
  const apiProxyTarget =
    process.env.API_PROXY_TARGET ?? rootEnv.API_PROXY_TARGET ?? 'http://127.0.0.1:3001';

  // Direct passthrough to the standalone Hono server (no BFF intermediary)
  const apiProxy = {
    '/api': {
      target: apiProxyTarget,
      changeOrigin: true,
    },
  };

  return {
    resolve: { tsconfigPaths: true },
    plugins: [
      vendorCorsPlugin(),
      devtools(),
      tailwindcss(),
      tanstackStart(),
      // 仅生产构建接入 Nitro：产出可独立运行的 `.output` SSR 产物，本地 dev / E2E 仍走 Vite。
      ...(command === 'build'
        ? [
            nitro({
              routeRules: {
                '/vendor/**': {
                  headers: {
                    'access-control-allow-origin': '*',
                    'cache-control': 'public, max-age=31536000, immutable',
                  },
                },
              },
            }),
          ]
        : []),
      viteReact({ compiler: { reportDiagnostics: true } }),
    ],
    server: {
      port: 3000,
      proxy: apiProxy,
    },
    preview: {
      port: 3000,
      proxy: apiProxy,
    },
  };
});
