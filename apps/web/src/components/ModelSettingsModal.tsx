import type { ModelConfig, ModelProvider } from '@code-tutor/shared';
import { Button } from '@heroui/react';
import { KeyRound, X } from 'lucide-react';
import { useState } from 'react';
import { useWorkbench } from '../state/workbench-context';

interface ModelSettingsModalProps {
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
    placeholder: 'deepseek-reasoner',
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

export function ModelSettingsModal({ isOpen, onClose }: ModelSettingsModalProps) {
  const { modelConfig, workbenchMode, saveModelConfig, switchToDemoMode } = useWorkbench();
  const [provider, setProvider] = useState<ModelProvider>(modelConfig?.provider ?? 'openai');
  const [modelName, setModelName] = useState(modelConfig?.model ?? 'gpt-4.1');
  const [apiKey, setApiKey] = useState(modelConfig?.apiKey ?? '');
  const [baseUrl, setBaseUrl] = useState(modelConfig?.baseUrl ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!isOpen) return null;

  const activeProvider = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const handleEnableLive = async () => {
    setErrorMsg(null);
    const trimmedModel = modelName.trim() || activeProvider.defaultModel;
    const trimmedKey = apiKey.trim();
    if (activeProvider.requiresKey && !trimmedKey) {
      setErrorMsg(`请填写 ${activeProvider.label} API Key，或选择本地 Ollama 模式`);
      return;
    }

    const nextConfig: ModelConfig = {
      provider,
      model: trimmedModel,
      ...(trimmedKey ? { apiKey: trimmedKey } : {}),
      ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
    };

    await saveModelConfig(nextConfig);
    setSavedNotice(true);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="模型与 API Key 配置"
      data-testid="model-settings-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--ct-border-strong)] bg-[var(--ct-surface)] p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--ct-text-2)]" strokeWidth={1.5} />
            <h2 className="text-sm font-medium text-[var(--ct-text)]">配置大模型 API Key</h2>
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="关闭模型配置弹窗"
            onPress={onClose}
            className="h-8 w-8 rounded-lg"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-[var(--ct-text-2)]">
          {workbenchMode === 'live'
            ? '当前处于实时 Pi 私教模式，支持流式苏格拉底引导、按需生成交互课件与自动修复。'
            : '当前处于免 API Key 演示模式，配置主流模型提供商或本地 Ollama 即可切换至实时 Pi 私教。'}
        </p>

        <div className="mt-4 space-y-4">
          <div>
            <label className="mb-2 block text-xs font-medium text-[var(--ct-text-2)]">
              模型提供商
            </label>
            <div className="flex flex-wrap gap-2">
              {PROVIDERS.map((item) => (
                <Button
                  key={item.id}
                  size="sm"
                  data-testid={`provider-btn-${item.id}`}
                  variant={provider === item.id ? 'primary' : 'outline'}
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
              className="mb-1.5 block text-xs font-medium text-[var(--ct-text-2)]"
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
              className="h-9 w-full rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 font-mono text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] transition-colors focus:border-[var(--ct-accent)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="api-key-input"
              className="mb-1.5 block text-xs font-medium text-[var(--ct-text-2)]"
            >
              API Key（本地 Ollama 可留空）
            </label>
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
              placeholder={activeProvider.requiresKey ? 'sk-...' : '本地 Ollama 无需填写'}
              className="h-9 w-full rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 font-mono text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] transition-colors focus:border-[var(--ct-accent)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="base-url-input"
              className="mb-1.5 block text-xs font-medium text-[var(--ct-text-2)]"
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
              className="h-9 w-full rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 font-mono text-xs text-[var(--ct-text)] placeholder:text-[var(--ct-text-3)] transition-colors focus:border-[var(--ct-accent)] focus:outline-none"
            />
          </div>
        </div>

        {errorMsg ? (
          <p
            data-testid="settings-error-notice"
            className="mt-4 rounded-lg border border-[var(--ct-red)]/30 bg-[var(--ct-red-soft)] px-3 py-2 text-xs text-[var(--ct-red)]"
          >
            {errorMsg}
          </p>
        ) : null}

        {savedNotice ? (
          <p
            data-testid="settings-saved-notice"
            className="mt-4 rounded-lg border border-[var(--ct-green)]/30 bg-[var(--ct-green-soft)] px-3 py-2 text-xs text-[var(--ct-green)]"
          >
            已激活实时 Pi 私教（{activeProvider.label} · {modelName || activeProvider.defaultModel}
            ）
          </p>
        ) : null}

        <div className="mt-6 flex items-center justify-between gap-2">
          {workbenchMode === 'live' ? (
            <Button
              size="sm"
              variant="ghost"
              data-testid="switch-to-demo-btn"
              onPress={() => {
                switchToDemoMode();
                onClose();
              }}
              className="h-9 rounded-lg px-3 text-xs font-medium"
            >
              切回免 Key 演示
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onPress={onClose}
              className="h-9 rounded-lg px-3 text-xs font-medium"
            >
              继续免 Key 体验
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            data-testid="save-model-settings-btn"
            onPress={() => void handleEnableLive()}
            className="h-9 rounded-lg px-4 text-xs font-medium"
          >
            启用实时私教
          </Button>
        </div>
      </div>
    </div>
  );
}
