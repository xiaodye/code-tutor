import type { AuthUser } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { useState, type FormEvent } from 'react';
import { useAuth, type AuthModalMode } from '../auth/auth-context';

export interface AuthFormProps {
  initialMode?: AuthModalMode;
  onSuccess?: (user: AuthUser) => void;
  testIdPrefix?: string;
}

export function AuthForm({
  initialMode = 'login',
  onSuccess,
  testIdPrefix = 'auth',
}: AuthFormProps) {
  const { login, register, isSubmitting } = useAuth();
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('请输入电子邮箱');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setErrorMessage('密码长度至少为 8 位');
      return;
    }
    if (!password) {
      setErrorMessage('请输入密码');
      return;
    }

    try {
      const authedUser =
        mode === 'register'
          ? await register(trimmedEmail, password)
          : await login(trimmedEmail, password);
      onSuccess?.(authedUser);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '操作失败，请稍后重试');
    }
  };

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="登录或注册"
        className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--ct-border)] bg-[var(--ct-bg)] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          data-testid={`${testIdPrefix}-tab-login`}
          onClick={() => {
            setMode('login');
            setErrorMessage(null);
          }}
          className={`h-8 rounded-lg text-xs font-medium transition-colors ${
            mode === 'login'
              ? 'bg-[var(--ct-surface-2)] text-[var(--ct-text)]'
              : 'text-[var(--ct-text-2)] hover:text-[var(--ct-text)]'
          }`}
        >
          登录
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          data-testid={`${testIdPrefix}-tab-register`}
          onClick={() => {
            setMode('register');
            setErrorMessage(null);
          }}
          className={`h-8 rounded-lg text-xs font-medium transition-colors ${
            mode === 'register'
              ? 'bg-[var(--ct-surface-2)] text-[var(--ct-text)]'
              : 'text-[var(--ct-text-2)] hover:text-[var(--ct-text)]'
          }`}
        >
          注册
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3" noValidate>
        <div className="space-y-1.5">
          <label
            htmlFor={`${testIdPrefix}-email`}
            className="block text-xs font-medium text-[var(--ct-text-2)]"
          >
            电子邮箱
          </label>
          <input
            id={`${testIdPrefix}-email`}
            data-testid={`${testIdPrefix}-email-input`}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="h-9 w-full rounded-lg border border-[var(--ct-border)] bg-[var(--ct-bg)] px-3 text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] focus:border-[var(--ct-accent)] focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={`${testIdPrefix}-password`}
            className="block text-xs font-medium text-[var(--ct-text-2)]"
          >
            密码
          </label>
          <input
            id={`${testIdPrefix}-password`}
            data-testid={`${testIdPrefix}-password-input`}
            type="password"
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'register' ? '至少 8 位密码' : '输入登录密码'}
            className="h-9 w-full rounded-lg border border-[var(--ct-border)] bg-[var(--ct-bg)] px-3 text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] focus:border-[var(--ct-accent)] focus:outline-none"
          />
        </div>

        {errorMessage ? (
          <p
            role="alert"
            data-testid={`${testIdPrefix}-error`}
            className="rounded-lg border border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] px-3 py-2 text-xs text-[var(--ct-red)]"
          >
            {errorMessage}
          </p>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          isDisabled={isSubmitting}
          data-testid={`${testIdPrefix}-submit-btn`}
          className="h-9 w-full rounded-lg text-xs font-medium"
        >
          {isSubmitting ? '处理中…' : mode === 'register' ? '注册并登录' : '登录'}
        </Button>
      </form>
    </div>
  );
}
