import { HeadContent, Link, Scripts, createRootRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { RouterProvider } from 'react-aria-components';
import { WorkbenchLayout } from '../components/WorkbenchLayout';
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
        href: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 32 32%22%3E%3Crect width=%2232%22 height=%2232%22 rx=%228%22 fill=%22%233b82f6%22/%3E%3Ctext x=%2216%22 y=%2221%22 font-size=%2214%22 text-anchor=%22middle%22 fill=%22white%22 font-family=%22sans-serif%22 font-weight=%22700%22%3ECT%3C/text%3E%3C/svg%3E',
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
      className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--ct-border-strong)] bg-[var(--ct-surface)] p-8 text-center"
    >
      <p className="font-mono text-xs font-semibold text-[var(--ct-accent)]">404</p>
      <h1 className="mt-1 text-base font-semibold text-[var(--ct-text)]">未找到目标页面</h1>
      <p className="mt-1.5 text-xs text-[var(--ct-text-2)]">
        该路由不存在，请返回 CodeTutor 学习工作台继续体验。
      </p>
      <Link
        to="/"
        className="mt-4 inline-flex h-8 items-center rounded-lg bg-[var(--ct-accent)] px-3.5 text-xs font-medium text-white hover:opacity-90"
      >
        返回交互课件舞台
      </Link>
    </div>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  const router = useRouter();

  return (
    <html lang="zh-CN" className="dark" data-theme="dark" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        <RouterProvider
          navigate={(to) => {
            void router.navigate({ to });
          }}
          useHref={(to) => (to ? router.buildLocation({ to }).href : '')}
        >
          <WorkbenchProvider>
            <WorkbenchLayout>{children}</WorkbenchLayout>
          </WorkbenchProvider>
        </RouterProvider>
        <Scripts />
      </body>
    </html>
  );
}
