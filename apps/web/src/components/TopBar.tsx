import { Button } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Moon, RefreshCw, Sun } from 'lucide-react';
import { DEMO_LIST } from '../demos/registry';
import { useWorkbench } from '../state/workbench-context';
import { ModelSettingsModal } from './ModelSettingsModal';

function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--ct-border-strong)] bg-[var(--ct-surface-2)]"
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
        <path
          d="M6.25 4.25L2.75 8l3.5 3.75M9.75 4.25L13.25 8l-3.5 3.75"
          stroke="var(--ct-text)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="8" cy="8" r="1.25" fill="var(--ct-accent-ink)" />
      </svg>
    </span>
  );
}

export function TopBar() {
  const {
    theme,
    toggleTheme,
    workbenchMode,
    modelConfig,
    activeDemo,
    setActiveDemo,
    health,
    healthLoading,
    refreshHealth,
    totalTokens,
    isSettingsOpen,
    openSettings,
    closeSettings,
  } = useWorkbench();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();

  const isHealthy = health?.status === 'ok';
  const pgOk = health?.services.postgres.ok ?? false;
  const redisOk = health?.services.redis.ok ?? false;

  const healthLabel = healthLoading
    ? '检测服务中'
    : isHealthy
      ? `PG + Redis 就绪 (${health.services.postgres.latencyMs}ms / ${health.services.redis.latencyMs}ms)`
      : `后端降级 (PG:${pgOk ? 'ok' : 'down'} · Redis:${redisOk ? 'ok' : 'down'})`;

  const healthDotClass = healthLoading
    ? 'bg-[var(--ct-text-3)]'
    : isHealthy
      ? 'bg-[var(--ct-green)]'
      : 'bg-[var(--ct-red)]';

  return (
    <>
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[var(--ct-border)] bg-[var(--ct-surface)] px-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <BrandMark />
            <span className="text-sm font-medium text-[var(--ct-text)]">CodeTutor</span>
          </div>

          <span aria-hidden="true" className="h-4 w-px bg-[var(--ct-border)]" />

          <Button
            size="sm"
            variant="outline"
            data-testid="demo-mode-settings-btn"
            onPress={openSettings}
            className="h-7 gap-2 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2.5 text-xs font-normal text-[var(--ct-text-2)] hover:border-[var(--ct-border-strong)] hover:text-[var(--ct-text)]"
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                workbenchMode === 'live' ? 'bg-[var(--ct-accent-ink)]' : 'bg-[var(--ct-text-3)]'
              }`}
            />
            {workbenchMode === 'live' ? (
              <span className="truncate">
                实时私教 ·{' '}
                <span className="font-mono text-[var(--ct-text)]">
                  {modelConfig?.provider}/{modelConfig?.model}
                </span>
              </span>
            ) : (
              <span>免 Key 演示 · 配置模型</span>
            )}
          </Button>

          <nav
            aria-label="内置实验主题切换"
            className="hidden items-center gap-0.5 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-bg)] p-0.5 md:flex"
          >
            {DEMO_LIST.map((item) => {
              const active = workbenchMode === 'demo' && activeDemo === item.id;
              return (
                <Button
                  key={item.id}
                  size="sm"
                  variant="ghost"
                  data-testid={`demo-pill-${item.id}`}
                  onPress={() => {
                    setActiveDemo(item.id);
                    if (pathname !== '/') {
                      void navigate({ to: '/' });
                    }
                  }}
                  className={`h-7 rounded-[6px] px-3 text-xs font-medium ${
                    active
                      ? 'border border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-text)]'
                      : 'border border-transparent text-[var(--ct-text-2)] hover:text-[var(--ct-text)]'
                  }`}
                >
                  {item.shortLabel}
                </Button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            data-testid="health-badge"
            aria-label="刷新后端健康状态"
            onPress={() => void refreshHealth()}
            className="h-7 gap-2 rounded-lg px-2 font-mono text-xs font-normal tabular-nums text-[var(--ct-text-3)] hover:text-[var(--ct-text-2)]"
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${healthDotClass}`}
            />
            <span className="hidden sm:inline">{healthLabel}</span>
            <RefreshCw
              className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`}
              strokeWidth={1.5}
            />
          </Button>

          <span aria-hidden="true" className="hidden h-4 w-px bg-[var(--ct-border)] lg:block" />

          <div
            data-testid="ledger-pill"
            className="hidden h-7 items-center px-2 font-mono text-xs tabular-nums text-[var(--ct-text-3)] lg:inline-flex"
          >
            {totalTokens} tokens
          </div>

          <Button
            isIconOnly
            size="sm"
            variant="outline"
            data-testid="theme-toggle"
            aria-label="切换明暗主题"
            onPress={toggleTheme}
            className="h-8 w-8 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-text-2)] hover:text-[var(--ct-text)]"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <Moon className="h-4 w-4" strokeWidth={1.5} />
            )}
          </Button>
        </div>
      </header>

      <ModelSettingsModal isOpen={isSettingsOpen} onClose={closeSettings} />
    </>
  );
}
