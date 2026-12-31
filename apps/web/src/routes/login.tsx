import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useAuth } from '../auth/auth-context';
import { sanitizeRedirectPath } from '../auth/auth-redirect';
import { AuthForm } from '../components/AuthForm';
import { BrandMark } from '../components/BrandMark';

interface LoginRouteSearch {
  redirect?: string;
}

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): LoginRouteSearch => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
  }),
  component: LoginPage,
});

function LoginPage() {
  const { redirect } = Route.useSearch();
  const { user, authReady } = useAuth();
  const navigate = useNavigate();
  const safeTarget = sanitizeRedirectPath(redirect, '/');

  useEffect(() => {
    if (authReady && user) {
      void navigate({ href: safeTarget, replace: true });
    }
  }, [authReady, user, navigate, safeTarget]);

  return (
    <div
      data-testid="login-page"
      className="flex h-full min-h-0 flex-1 items-center justify-center bg-[var(--ct-bg)] p-6"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[var(--ct-border-strong)] bg-[var(--ct-surface)] p-6 shadow-xl">
        <div className="mb-5 flex items-center gap-2.5">
          <BrandMark />
          <div>
            <h1 className="text-sm font-medium text-[var(--ct-text)]">CodeTutor</h1>
            <p className="text-xs text-[var(--ct-text-2)]">邮箱登录或快速创建个人账号</p>
          </div>
        </div>

        <AuthForm
          initialMode="login"
          testIdPrefix="login-page"
          onSuccess={() => {
            void navigate({ href: safeTarget, replace: true });
          }}
        />

        <div className="mt-4 flex items-center justify-between border-t border-[var(--ct-border)] pt-3 text-xs text-[var(--ct-text-3)]">
          <span>免邮箱验证，即刻开始</span>
          <Link to="/" className="text-[var(--ct-accent-ink)] hover:underline">
            先看内置示例
          </Link>
        </div>
      </div>
    </div>
  );
}
