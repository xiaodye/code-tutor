import { HeadContent, Link, Scripts, createRootRoute, useRouter } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { RouterProvider } from 'react-aria-components';
import { AuthProvider } from '../auth/auth-context';
import { AuthModal } from '../components/AuthModal';
import { WorkbenchLayout } from '../components/WorkbenchLayout';
import { createQueryClient } from '../query/query-client';
import { THEME_INIT_SCRIPT } from '../state/theme-storage';
import { WorkbenchProvider } from '../state/workbench-context';
import appCss from '../styles.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'CodeTutor — AI 编程与 CS 深度学习工作台' },
    ],
    links: [
      {
        rel: 'icon',
        href: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 32 32%22%3E%3Crect width=%2232%22 height=%2232%22 rx=%227%22 fill=%22%2317181b%22/%3E%3Crect x=%221%22 y=%221%22 width=%2230%22 height=%2230%22 rx=%226%22 fill=%22none%22 stroke=%22%23ededef%22 stroke-opacity=%220.16%22/%3E%3Cpath d=%22M13 10L8 16l5 6M19 10l5 6-5 6%22 fill=%22none%22 stroke=%22%23ededef%22 stroke-width=%222%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22/%3E%3Ccircle cx=%2216%22 cy=%2216%22 r=%222%22 fill=%22%233b66df%22/%3E%3C/svg%3E',
      },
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
      <p className="mt-2 text-xs text-(--ct-text-2)">该路由不存在，请返回 CodeTutor 学习工作台</p>
      <Link
        to="/"
        className="mt-4 inline-flex h-8 items-center rounded-lg bg-(--ct-accent) px-4 text-xs font-medium text-white transition-colors hover:bg-(--ct-accent-hover)"
      >
        返回交互课件舞台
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
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <WorkbenchProvider>
                <WorkbenchLayout>{children}</WorkbenchLayout>
                <AuthModal />
              </WorkbenchProvider>
            </AuthProvider>
          </QueryClientProvider>
        </RouterProvider>
        <Scripts />
      </body>
    </html>
  );
}
