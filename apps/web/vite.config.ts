import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { devtools } from '@tanstack/devtools-vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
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
    plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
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
