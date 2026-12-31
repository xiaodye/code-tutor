import { Button } from '@heroui/react';
import { X } from 'lucide-react';
import { useAuth } from '../auth/auth-context';
import { AuthForm } from './AuthForm';

export function AuthModal() {
  const { authModalOpen, authModalMode, closeAuthModal } = useAuth();

  if (!authModalOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="登录或注册 CodeTutor"
      data-testid="auth-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeAuthModal();
        }
      }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-[var(--ct-border-strong)] bg-[var(--ct-surface)] p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-[var(--ct-text)]">账号登录与注册</h2>
            <p className="mt-1 text-xs text-[var(--ct-text-2)]">
              登录后可保存个人学习会话与加密大模型配置
            </p>
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="关闭认证弹窗"
            data-testid="auth-modal-close-btn"
            onPress={closeAuthModal}
            className="h-7 w-7 shrink-0 rounded-lg text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>

        <AuthForm key={authModalMode} initialMode={authModalMode} testIdPrefix="auth-modal" />
      </div>
    </div>
  );
}
