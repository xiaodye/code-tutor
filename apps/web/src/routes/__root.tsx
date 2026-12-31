import { HeadContent, Link, Scripts, createRootRoute, useRouter } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { RouterProvider } from 'react-aria-components';
import { createQueryClient } from '../query/query-client';
import { THEME_INIT_SCRIPT } from '../state/theme-store';
import appCss from '../styles.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'WarmTutor — 面向硬核概念的跨学科学习工作台' },
    ],
    links: [
      { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'manifest', href: '/site.webmanifest' },
      { rel: 'stylesheet', href: appCss },
    ],
  }),
  notFoundComponent: RootNotFound,
  shellComponent: RootDocument,
});

function RootNotFound() {
  return (
    <div
      data-testid="route-not-found"
      className="flex h-full flex-col items-center justify-center bg-(--ct-bg) p-8 text-center"
    >
      <p className="font-mono text-xs font-medium tabular-nums text-(--ct-accent-ink)">404</p>
      <h1 className="mt-2 text-base font-medium text-(--ct-text)">未找到目标页面</h1>
      <p className="mt-2 text-xs text-(--ct-text-2)">该路由不存在，请返回 WarmTutor 学习工作台</p>
      <Link
        to="/app"
        className="mt-4 inline-flex h-8 items-center rounded-lg bg-(--ct-accent) px-4 text-xs font-medium text-white transition-colors hover:bg-(--ct-accent-hover)"
      >
        返回学习工作台
      </Link>
    </div>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  const router = useRouter();
  // 每个页面加载 / SSR 请求单独创建查询客户端，避免缓存跨请求或跨账号共享
  const [queryClient] = useState(() => createQueryClient());

  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        <RouterProvider
          navigate={(to) => {
            void router.navigate({ to });
          }}
          useHref={(to) => (to ? router.buildLocation({ to }).href : '')}
        >
          {/* 公开落地页不挂载认证与工作台上下文，仅共享查询客户端宿主 */}
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </RouterProvider>
        <Scripts />
      </body>
    </html>
  );
}
