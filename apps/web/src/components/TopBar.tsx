import { Button } from '@heroui/react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Activity, Coins, KeyRound, Moon, RefreshCw, Sparkles, Sun } from 'lucide-react';
import { DEMO_LIST } from '../demos/registry';
import { useWorkbench } from '../state/workbench-context';
import { ModelSettingsModal } from './ModelSettingsModal';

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
    ? '检测服务中...'
    : isHealthy
      ? `PG + Redis 就绪 (${health.services.postgres.latencyMs}ms / ${health.services.redis.latencyMs}ms)`
      : `后端降级 (PG:${pgOk ? 'ok' : 'down'} · Redis:${redisOk ? 'ok' : 'down'})`;

  return (
    <>
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--ct-border)] bg-[var(--ct-surface)] px-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--ct-accent)] text-xs font-bold text-white">
              CT
            </div>
            <span className="text-sm font-semibold tracking-tight text-[var(--ct-text)]">
              CodeTutor
            </span>
            <Button
              size="sm"
              variant="ghost"
              data-testid="demo-mode-settings-btn"
              onPress={openSettings}
              className={`h-6 gap-1 rounded-full border px-2 text-[11px] font-medium ${
                workbenchMode === 'live'
                  ? 'border-[var(--ct-accent)]/40 bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                  : 'border-[var(--ct-teal)]/35 bg-[var(--ct-teal-soft)] text-[var(--ct-teal)]'
              }`}
            >
              {workbenchMode === 'live' ? (
                <>
                  <Sparkles className="h-3 w-3" />
                  <span>
                    实时私教 · {modelConfig?.provider}/{modelConfig?.model}
                  </span>
                </>
              ) : (
                <>
                  <KeyRound className="h-3 w-3" />
                  <span>免 Key 演示 · 配置模型</span>
                </>
              )}
            </Button>
          </div>

          <nav
            aria-label="精品演示切换"
            className="hidden items-center gap-1 rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] p-0.5 md:flex"
          >
            {DEMO_LIST.map((item) => {
              const active = workbenchMode === 'demo' && activeDemo === item.id;
              return (
                <Button
                  key={item.id}
                  size="sm"
                  variant={active ? 'secondary' : 'ghost'}
                  data-testid={`demo-pill-${item.id}`}
                  onPress={() => {
                    setActiveDemo(item.id);
                    if (pathname !== '/') {
                      void navigate({ to: '/' });
                    }
                  }}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium ${
                    active
                      ? 'bg-[var(--ct-surface)] text-[var(--ct-text)] shadow-xs'
                      : 'text-[var(--ct-text-2)]'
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
            className={`h-7 gap-1.5 rounded-full border px-2.5 text-[11px] font-medium ${
              healthLoading
                ? 'border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-text-2)]'
                : isHealthy
                  ? 'border-[var(--ct-green)]/30 bg-[var(--ct-green-soft)] text-[var(--ct-green)]'
                  : 'border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] text-[var(--ct-red)]'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{healthLabel}</span>
            <RefreshCw className={`h-3 w-3 ${healthLoading ? 'animate-spin' : ''}`} />
          </Button>

          <div
            data-testid="ledger-pill"
            className="hidden items-center gap-1.5 rounded-full border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--ct-text-2)] lg:inline-flex"
          >
            <Coins className="h-3.5 w-3.5 text-[var(--ct-amber)]" />
            <span>{totalTokens} tokens</span>
          </div>

          <Button
            isIconOnly
            size="sm"
            variant="outline"
            data-testid="theme-toggle"
            aria-label="切换明暗主题"
            onPress={toggleTheme}
            className="h-7 w-7 rounded-md border-[var(--ct-border)] bg-[var(--ct-surface-2)] text-[var(--ct-text)]"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </header>

      <ModelSettingsModal isOpen={isSettingsOpen} onClose={closeSettings} />
    </>
  );
}
