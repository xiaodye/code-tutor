import {
  TokenLedgerResponseSchema,
  type ModelProvider,
  type SaveModelConfigInput,
  type TokenLedgerResponse,
} from '@warm-tutor/shared';
import { Button } from '@heroui/react';
import {
  Activity,
  Gauge,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/auth-context';
import { useHealthStatusView, useModelConfigView } from '../query/use-server-state';
import { useResolvedTheme, useThemeStore, type ThemePreference } from '../state/theme-store';
import {
  useChatState,
  useStageState,
  useWorkbenchActions,
  useWorkbenchUiState,
} from '../state/workbench-provider';
import type { SettingsTab } from '../state/workbench-store';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PROVIDERS: Array<{
  id: ModelProvider;
  label: string;
  defaultModel: string;
  placeholder: string;
  requiresKey: boolean;
}> = [
  {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4.1',
    placeholder: 'gpt-4.1 / o3-mini',
    requiresKey: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    defaultModel: 'claude-sonnet-4-5',
    placeholder: 'claude-sonnet-4-5',
    requiresKey: true,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    defaultModel: 'gemini-2.5-pro',
    placeholder: 'gemini-2.5-pro',
    requiresKey: true,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultModel: 'deepseek-reasoner',
    placeholder: 'deepseek-flash / deepseek-reasoner',
    requiresKey: true,
  },
  {
    id: 'ollama',
    label: 'Ollama (本地)',
    defaultModel: 'qwen2.5-coder:14b',
    placeholder: 'qwen2.5-coder:14b',
    requiresKey: false,
  },
];

const THEME_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  description: string;
  icon: typeof Monitor;
}> = [
  {
    id: 'system',
    label: '跟随系统',
    description: '实时同步操作系统明暗外观',
    icon: Monitor,
  },
  {
    id: 'light',
    label: '浅色',
    description: '明亮高对比阅读与实验台',
    icon: Sun,
  },
  {
    id: 'dark',
    label: '深色',
    description: '低眩光石墨灰沉浸工作台',
    icon: Moon,
  },
];

const SETTINGS_TABS: Array<{
  id: SettingsTab;
  label: string;
  icon: typeof KeyRound;
}> = [
  { id: 'general', label: '通用', icon: SlidersHorizontal },
  { id: 'model', label: '模型配置', icon: KeyRound },
  { id: 'token', label: 'Token', icon: Gauge },
];

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  if (!isOpen) return null;
  return <SettingsModalDialog onClose={onClose} />;
}

function SettingsModalDialog({ onClose }: { onClose: () => void }) {
  const { isHealthDegraded } = useHealthStatusView();
  const settingsTab = useWorkbenchUiState((state) => state.settingsTab);
  const setSettingsTab = useWorkbenchUiState((state) => state.setSettingsTab);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="应用设置"
      data-testid="settings-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="flex h-[min(820px,92vh)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-(--ct-border-strong) bg-(--ct-surface)">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-(--ct-border) px-5 py-4">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-(--ct-text-2)" strokeWidth={1.5} />
            <h2 className="text-sm font-medium text-(--ct-text)">设置</h2>
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            data-testid="close-settings-btn"
            aria-label="关闭设置弹窗"
            onPress={onClose}
            className="h-8 w-8 rounded-lg text-(--ct-text-2) hover:text-(--ct-text)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div
            role="tablist"
            aria-label="设置分区"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-(--ct-border) bg-(--ct-bg)/50 p-2 md:w-44 md:flex-col md:border-r md:border-b-0 md:p-3"
          >
            {SETTINGS_TABS.map((tab) => {
              const Icon = tab.icon;
              const selected = settingsTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`settings-tab-${tab.id}`}
                  onClick={() => setSettingsTab(tab.id)}
                  className={`flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-xs font-medium md:w-full ${
                    selected
                      ? 'border-(--ct-border-strong) bg-(--ct-surface) text-(--ct-text)'
                      : 'border-transparent text-(--ct-text-2) hover:bg-(--ct-surface-2)/70 hover:text-(--ct-text)'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{tab.label}</span>
                  {tab.id === 'general' && isHealthDegraded ? (
                    <span
                      data-testid="status-tab-degraded-dot"
                      aria-label="后端服务异常"
                      className="ml-auto h-1.5 w-1.5 rounded-full bg-(--ct-red)"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div
            data-testid="settings-content-scroll"
            className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6"
          >
            {settingsTab === 'general' ? <GeneralSettingsTab onClose={onClose} /> : null}
            {settingsTab === 'model' ? <ModelSettingsTab onClose={onClose} /> : null}
            {settingsTab === 'token' ? <TokenSettingsTab /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function GeneralSettingsTab({ onClose }: { onClose: () => void }) {
  return (
    <div data-testid="settings-panel-general" className="space-y-6">
      <section aria-label="外观主题">
        <AppearanceSettingsSection />
      </section>

      <AccountSettingsSection onClose={onClose} />

      <section aria-label="系统状态" className="border-t border-(--ct-border) pt-6">
        <div className="mb-3 flex items-center gap-2">
          <Activity className="h-3.5 w-3.5 text-(--ct-text-2)" strokeWidth={1.5} />
          <h3 className="text-xs font-medium text-(--ct-text)">系统状态</h3>
        </div>
        <SystemStatusSection />
      </section>
    </div>
  );
}

function AccountSettingsSection({ onClose }: { onClose: () => void }) {
  const { user, logout } = useAuth();
  if (!user) return null;

  return (
    <section
      data-testid="settings-account-section"
      aria-label="账号"
      className="border-t border-(--ct-border) pt-6"
    >
      <h3 className="mb-3 text-xs font-medium text-(--ct-text)">账号</h3>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-(--ct-border) bg-(--ct-bg)/60 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <UserRound className="h-3.5 w-3.5 shrink-0 text-(--ct-accent-ink)" strokeWidth={1.5} />
          <span
            data-testid="settings-user-email"
            title={user.email}
            className="truncate font-mono text-[11px] text-(--ct-text)"
          >
            {user.email}
          </span>
        </div>
        <Button
          size="sm"
          variant="outline"
          data-testid="settings-logout-btn"
          onPress={() => {
            void logout();
            onClose();
          }}
          className="h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium"
        >
          <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>退出登录</span>
        </Button>
      </div>
    </section>
  );
}

function ModelSettingsTab({ onClose }: { onClose: () => void }) {
  const { user, openAuthModal } = useAuth();
  const { modelConfig, hasModelConfig } = useModelConfigView();
  const { saveModelConfig, clearModelConfig } = useWorkbenchActions();
  const [provider, setProvider] = useState<ModelProvider>(modelConfig?.provider ?? 'openai');
  const [modelName, setModelName] = useState(modelConfig?.model ?? 'gpt-4.1');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(modelConfig?.baseUrl ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const activeProvider = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];
  const hasSavedKeyForCurrentProvider =
    Boolean(modelConfig?.hasApiKey) && modelConfig?.provider === provider;

  const handleEnableLive = async () => {
    setErrorMsg(null);
    if (!user) {
      setErrorMsg('请先登录后再保存加密模型配置');
      return;
    }
    const trimmedModel = modelName.trim() || activeProvider.defaultModel;
    const trimmedKey = apiKey.trim();
    if (activeProvider.requiresKey && !trimmedKey && !hasSavedKeyForCurrentProvider) {
      setErrorMsg(`请填写 ${activeProvider.label} API Key，或选择本地 Ollama 模式`);
      return;
    }

    const nextConfig: SaveModelConfigInput = {
      provider,
      model: trimmedModel,
      ...(trimmedKey ? { apiKey: trimmedKey } : {}),
      baseUrl: baseUrl.trim(),
    };

    setIsSaving(true);
    return saveModelConfig(nextConfig)
      .then(() => {
        setApiKey('');
        setSavedNotice(true);
        onClose();
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : '保存模型配置失败');
      })
      .finally(() => {
        setIsSaving(false);
      });
  };

  return (
    <div data-testid="settings-panel-model">
      <p className="text-xs leading-relaxed text-(--ct-text-2)">
        {hasModelConfig
          ? 'API Key 已在服务端通过 AES-256-GCM 加密保存，浏览器仅展示脱敏掩码。'
          : '配置主流模型提供商或本地 Ollama 后即可创建个人实时私教会话；暂不配置也可直接体验左侧内置示例。'}
      </p>

      <div
        data-testid="model-current-summary"
        className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-(--ct-border) bg-(--ct-bg)/60 px-3 py-2 text-xs"
      >
        <span className="shrink-0 text-(--ct-text-3)">当前已保存模型</span>
        <span className="min-w-0 truncate font-mono text-(--ct-text)">
          {hasModelConfig && modelConfig
            ? `${modelConfig.provider}/${modelConfig.model}`
            : '未配置模型'}
        </span>
      </div>

      {!user ? (
        <div
          data-testid="model-config-auth-required"
          className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-(--ct-border-strong) bg-(--ct-surface-2) px-3 py-2.5 text-xs text-(--ct-text-2)"
        >
          <span>登录后可将 API Key 安全加密保存至服务端</span>
          <Button
            size="sm"
            variant="primary"
            data-testid="model-config-open-login-btn"
            onPress={() => {
              onClose();
              openAuthModal('login');
            }}
            className="h-7 shrink-0 rounded-lg px-3 text-xs font-medium"
          >
            登录 / 注册
          </Button>
        </div>
      ) : null}

      <div className="mt-4 space-y-4">
        <div>
          <label className="mb-2 block text-xs font-medium text-(--ct-text-2)">模型提供商</label>
          <div className="flex flex-wrap gap-2">
            {PROVIDERS.map((item) => (
              <Button
                key={item.id}
                size="sm"
                data-testid={`provider-btn-${item.id}`}
                variant={provider === item.id ? 'primary' : 'outline'}
                aria-pressed={provider === item.id}
                onPress={() => {
                  setProvider(item.id);
                  setModelName(item.defaultModel);
                  setErrorMsg(null);
                  setSavedNotice(false);
                }}
                className="h-8 rounded-lg px-3 text-xs font-medium"
              >
                {item.label}
              </Button>
            ))}
          </div>
        </div>

        <div>
          <label
            htmlFor="model-name-input"
            className="mb-1.5 block text-xs font-medium text-(--ct-text-2)"
          >
            模型名称
          </label>
          <input
            id="model-name-input"
            data-testid="model-name-input"
            type="text"
            value={modelName}
            onChange={(e) => {
              setModelName(e.target.value);
              setErrorMsg(null);
              setSavedNotice(false);
            }}
            placeholder={activeProvider.placeholder}
            className="h-9 w-full rounded-lg border border-(--ct-border) bg-(--ct-surface-2) px-3 font-mono text-xs text-(--ct-text) placeholder:text-(--ct-text-3) transition-colors focus:border-(--ct-accent) focus:outline-none"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="api-key-input" className="block text-xs font-medium text-(--ct-text-2)">
              API Key（本地 Ollama 可留空）
            </label>
            {hasSavedKeyForCurrentProvider ? (
              <span
                data-testid="api-key-mask-badge"
                className="rounded border border-(--ct-border) bg-(--ct-surface-2) px-1.5 py-0.5 font-mono text-[11px] text-(--ct-text-2)"
              >
                已加密保存 ••••{modelConfig?.apiKeyLast4 ?? ''}
              </span>
            ) : null}
          </div>
          <input
            id="api-key-input"
            data-testid="api-key-input"
            type="password"
            value={apiKey}
            onChange={(e) => {
              setApiKey(e.target.value);
              setErrorMsg(null);
              setSavedNotice(false);
            }}
            placeholder={
              hasSavedKeyForCurrentProvider
                ? '留空保留已保存的加密 Key，或输入新 Key 覆盖'
                : activeProvider.requiresKey
                  ? 'sk-...'
                  : '本地 Ollama 无需填写'
            }
            className="h-9 w-full rounded-lg border border-(--ct-border) bg-(--ct-surface-2) px-3 font-mono text-xs text-(--ct-text) placeholder:text-(--ct-text-3) transition-colors focus:border-(--ct-accent) focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="base-url-input"
            className="mb-1.5 block text-xs font-medium text-(--ct-text-2)"
          >
            自定义 Base URL（可选）
          </label>
          <input
            id="base-url-input"
            data-testid="base-url-input"
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder={
              provider === 'ollama' ? 'http://127.0.0.1:11434/v1' : '留空使用官方默认端点'
            }
            className="h-9 w-full rounded-lg border border-(--ct-border) bg-(--ct-surface-2) px-3 font-mono text-xs text-(--ct-text) placeholder:text-(--ct-text-3) transition-colors focus:border-(--ct-accent) focus:outline-none"
          />
        </div>
      </div>

      {errorMsg ? (
        <p
          data-testid="settings-error-notice"
          className="mt-4 rounded-lg border border-(--ct-red)/30 bg-(--ct-red-soft) px-3 py-2 text-xs text-(--ct-red)"
        >
          {errorMsg}
        </p>
      ) : null}

      {savedNotice ? (
        <p
          data-testid="settings-saved-notice"
          className="mt-4 rounded-lg border border-(--ct-green)/30 bg-(--ct-green-soft) px-3 py-2 text-xs text-(--ct-green)"
        >
          已保存实时 Pi 私教配置（{activeProvider.label} ·{' '}
          {modelName || activeProvider.defaultModel}）
        </p>
      ) : null}

      <div className="mt-6 flex items-center justify-between gap-2">
        {hasModelConfig ? (
          <Button
            size="sm"
            variant="ghost"
            data-testid="switch-to-demo-btn"
            onPress={() => {
              void clearModelConfig().then(onClose);
            }}
            className="h-9 rounded-lg px-3 text-xs font-medium"
          >
            清除模型配置
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            onPress={onClose}
            className="h-9 rounded-lg px-3 text-xs font-medium"
          >
            先看内置示例
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          isDisabled={isSaving || !user}
          data-testid="save-model-settings-btn"
          onPress={() => void handleEnableLive()}
          className="h-9 rounded-lg px-4 text-xs font-medium"
        >
          {isSaving ? '保存中…' : hasModelConfig ? '保存配置' : '启用实时私教'}
        </Button>
      </div>
    </div>
  );
}

function AppearanceSettingsSection() {
  const theme = useResolvedTheme();
  const themePreference = useThemeStore((state) => state.themePreference);
  const setThemePreference = useThemeStore((state) => state.setThemePreference);

  return (
    <div data-testid="settings-panel-appearance" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-(--ct-text)">外观主题</h3>
        <span
          data-testid="theme-resolved-indicator"
          className="shrink-0 rounded-md border border-(--ct-border) bg-(--ct-surface-2) px-2 py-1 text-[11px] font-medium text-(--ct-text-2)"
        >
          当前生效：{theme === 'dark' ? '深色' : '浅色'}
        </span>
      </div>

      <p className="text-xs leading-relaxed text-pretty text-(--ct-text-2)">
        选择工作台与交互课件沙箱的明暗主题模式，切换即刻同步并持久保存。
      </p>

      <div role="group" aria-label="外观主题选择" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {THEME_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = themePreference === option.id;
          return (
            <button
              key={option.id}
              type="button"
              data-testid={`theme-option-${option.id}`}
              aria-pressed={active}
              onClick={() => setThemePreference(option.id)}
              className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors ${
                active
                  ? 'border-(--ct-accent) bg-(--ct-accent-soft) text-(--ct-text)'
                  : 'border-(--ct-border) bg-(--ct-surface-2)/60 text-(--ct-text-2) hover:border-(--ct-border-strong) hover:text-(--ct-text)'
              }`}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
                  active
                    ? 'border-(--ct-accent)/40 bg-(--ct-surface) text-(--ct-accent-ink)'
                    : 'border-(--ct-border) bg-(--ct-surface) text-(--ct-text-2)'
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={1.5} />
              </span>
              <div>
                <div className="text-xs font-medium text-(--ct-text)">{option.label}</div>
                <p className="mt-0.5 text-[11px] leading-snug text-pretty text-(--ct-text-3)">
                  {option.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TokenSettingsTab() {
  const totalTokens = useChatState((state) => state.totalTokens);
  const { user } = useAuth();
  const [ledgerState, setLedgerState] = useState<{
    userId: string;
    data: TokenLedgerResponse;
  } | null>(null);
  const ledger = user && ledgerState?.userId === user.id ? ledgerState.data : null;

  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetch('/api/observability/ledger', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: unknown) => {
        if (!active || !json) return;
        const parsed = TokenLedgerResponseSchema.safeParse(json);
        if (parsed.success) setLedgerState({ userId: user.id, data: parsed.data });
      })
      .catch(() => {
        // 离线免 Key 模式降级展示前端本地累计 Token
      });
    return () => {
      active = false;
    };
  }, [user]);

  return (
    <div data-testid="settings-panel-token" className="space-y-4">
      <p className="text-xs leading-relaxed text-(--ct-text-2)">
        登录后汇总账号下各场景的真实模型调用；未登录或离线时仅展示当前浏览器累计用量。
      </p>

      <div
        data-testid="token-usage-stat"
        className="space-y-3 rounded-xl border border-(--ct-border) bg-(--ct-bg)/60 px-4 py-3"
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-(--ct-text)">累计 Token 用量与场景账本</p>
            <p className="mt-0.5 text-[11px] leading-snug text-pretty text-(--ct-text-3)">
              区分主对话、活教材、课件迭代、自修复与记忆蒸馏开销
            </p>
          </div>
          <span className="font-mono text-sm font-medium tabular-nums text-(--ct-text)">
            {ledger ? ledger.totalTokens : totalTokens} tokens
          </span>
        </div>

        {ledger ? (
          <div
            data-testid="token-ledger-breakdown"
            className="grid grid-cols-1 gap-1.5 border-t border-(--ct-border) pt-2.5 sm:grid-cols-2"
          >
            {ledger.byScene.map((entry) => (
              <div
                key={entry.scene}
                data-testid={`ledger-scene-${entry.scene}`}
                className="flex items-center justify-between rounded-lg bg-(--ct-surface) px-2.5 py-1.5 text-[11px]"
              >
                <span className="text-(--ct-text-2)">
                  {LEDGER_SCENE_LABELS[entry.scene] ?? entry.scene}
                </span>
                <span className="font-mono tabular-nums text-(--ct-text)">
                  {entry.totalTokens} tok · {entry.totalDurationMs}ms
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ServiceStatusCard({
  testId,
  name,
  ok,
  latencyMs,
  loading,
  degradedLabel = '异常',
  degradedTone = 'red',
  error,
}: {
  testId: string;
  name: string;
  ok: boolean;
  latencyMs: number | null;
  loading: boolean;
  degradedLabel?: string;
  degradedTone?: 'red' | 'amber';
  error?: string;
}) {
  const statusColor = loading
    ? 'text-(--ct-text-3)'
    : ok
      ? 'text-(--ct-green)'
      : degradedTone === 'amber'
        ? 'text-(--ct-amber)'
        : 'text-(--ct-red)';

  return (
    <div
      data-testid={testId}
      className="rounded-xl border border-(--ct-border) bg-(--ct-bg)/60 px-4 py-3"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-(--ct-text)">{name}</span>
        <span className={`font-mono text-[11px] tabular-nums ${statusColor}`}>
          {loading ? '检测中' : ok ? '正常' : degradedLabel}
        </span>
      </div>
      <p className="mt-1.5 font-mono text-sm font-medium tabular-nums text-(--ct-text-2)">
        {latencyMs !== null ? `${latencyMs}ms` : '--'}
      </p>
      {!loading && !ok && error ? (
        <p className="mt-1 truncate text-[11px] text-(--ct-text-3)" title={error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

const LEDGER_SCENE_LABELS: Record<string, string> = {
  tutor: '主私教对话',
  lesson_create: '活教材撰写',
  lesson_patch: '活教材局部修订',
  lab_generate: '交互课件生成',
  lab_iterate: '课件增量迭代',
  lab_heal: '沙箱自修复',
  memory_distill: '异步记忆蒸馏',
};

function SystemStatusSection() {
  const {
    health,
    healthError,
    healthLoading,
    isHealthDegraded,
    isResearchDegraded,
    refreshHealth,
  } = useHealthStatusView();
  const bridge = useStageState((state) => state.bridge);

  const searxngHealth = health?.services.searxng;

  const overallStatusText = healthLoading
    ? '正在检测后端服务...'
    : isHealthDegraded
      ? healthError || '后端核心存储处于降级状态'
      : isResearchDegraded
        ? 'PG + Redis 就绪 · 联网调研降级'
        : 'PG + Redis 就绪';

  return (
    <div data-testid="settings-panel-status" className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-(--ct-border) bg-(--ct-surface-2)/60 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              healthLoading
                ? 'bg-(--ct-text-3)'
                : isHealthDegraded
                  ? 'bg-(--ct-red)'
                  : isResearchDegraded
                    ? 'bg-(--ct-amber)'
                    : 'bg-(--ct-green)'
            }`}
          />
          <div className="min-w-0">
            <p data-testid="health-status-summary" className="text-xs font-medium text-(--ct-text)">
              {overallStatusText}
            </p>
            <p className="mt-0.5 text-[11px] text-(--ct-text-3)">
              {isResearchDegraded && !isHealthDegraded
                ? 'SearXNG 不可达仅影响自主联网调研，不阻断基础对话与历史存储'
                : '用于持久化学习会话、交互课件、联网调研与异步记忆图谱任务'}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          data-testid="refresh-health-btn"
          aria-label="重新检测后端状态"
          isDisabled={healthLoading}
          onPress={() => void refreshHealth()}
          className="h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`}
            strokeWidth={1.5}
          />
          <span>重新检测</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ServiceStatusCard
          testId="health-postgres-status"
          name="PostgreSQL"
          ok={health?.services.postgres.ok ?? false}
          latencyMs={health ? health.services.postgres.latencyMs : null}
          loading={healthLoading}
          error={health?.services.postgres.error}
        />
        <ServiceStatusCard
          testId="health-redis-status"
          name="Redis"
          ok={health?.services.redis.ok ?? false}
          latencyMs={health ? health.services.redis.latencyMs : null}
          loading={healthLoading}
          error={health?.services.redis.error}
        />
        <ServiceStatusCard
          testId="health-searxng-status"
          name="SearXNG"
          ok={searxngHealth?.ok ?? false}
          latencyMs={searxngHealth ? searxngHealth.latencyMs : null}
          loading={healthLoading}
          degradedLabel="调研降级"
          degradedTone="amber"
          error={searxngHealth?.error}
        />
      </div>

      <div
        data-testid="bridge-telemetry-panel"
        className="rounded-xl border border-(--ct-border) bg-(--ct-bg)/60 px-4 py-3"
      >
        <div>
          <p className="text-xs font-medium text-(--ct-text)">课件交互桥接</p>
          <p className="mt-0.5 text-[11px] text-(--ct-text-3)">
            记录画布状态同步与学习里程碑唤醒次数，仅用于排查问题
          </p>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-(--ct-border) pt-2.5 sm:grid-cols-2">
          <div className="rounded-lg bg-(--ct-surface) px-3 py-2">
            <p className="text-[11px] text-(--ct-text-3)">最近一次同步</p>
            <p
              data-testid="bridge-sync-summary"
              className="mt-0.5 break-all font-mono text-xs text-(--ct-text) tabular-nums"
            >
              同步 {bridge.syncCount} 次 · {bridge.lastReason}
            </p>
          </div>
          <div className="rounded-lg bg-(--ct-surface) px-3 py-2">
            <p className="text-[11px] text-(--ct-text-3)">里程碑唤醒</p>
            <p
              data-testid="bridge-milestone-count"
              className="mt-0.5 font-mono text-xs text-(--ct-text) tabular-nums"
            >
              {bridge.milestoneCount} 次
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
