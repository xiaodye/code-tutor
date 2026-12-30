import { HeadContent, Scripts, createRootRoute, useRouter } from '@tanstack/react-router';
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
  shellComponent: RootDocument,
});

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
