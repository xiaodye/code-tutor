import { Button } from '@heroui/react';
import { KeyRound, X } from 'lucide-react';
import { useState } from 'react';

interface ModelSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const MODEL_DRAFT_STORAGE_KEY = 'codetutor.modelDraft';

const PROVIDERS = [
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-4.1', placeholder: 'gpt-4.1 / o3-mini' },
  {
    id: 'anthropic',
    label: 'Anthropic',
    defaultModel: 'claude-sonnet-4-5',
    placeholder: 'claude-sonnet-4-5',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    defaultModel: 'gemini-2.5-pro',
    placeholder: 'gemini-2.5-pro',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultModel: 'deepseek-reasoner',
    placeholder: 'deepseek-reasoner',
  },
  {
    id: 'ollama',
    label: 'Ollama (本地)',
    defaultModel: 'qwen2.5-coder:14b',
    placeholder: 'qwen2.5-coder:14b',
  },
] as const;

type ProviderId = (typeof PROVIDERS)[number]['id'];

/**
 * 读取本地暂存的模型草稿配置，避免关闭弹窗后丢失用户输入。
 */
function readSavedModelDraft(): { provider: ProviderId; modelName: string } {
  if (typeof window === 'undefined') {
    return { provider: 'openai', modelName: 'gpt-4.1' };
  }
  try {
    const raw = window.localStorage.getItem(MODEL_DRAFT_STORAGE_KEY);
    if (!raw) return { provider: 'openai', modelName: 'gpt-4.1' };
    const parsed = JSON.parse(raw) as { provider?: string; modelName?: string };
    const matched = PROVIDERS.find((p) => p.id === parsed.provider);
    if (matched) {
      return { provider: matched.id, modelName: parsed.modelName || matched.defaultModel };
    }
  } catch {
    // Ignore corrupted local draft entries.
  }
  return { provider: 'openai', modelName: 'gpt-4.1' };
}

export function ModelSettingsModal({ isOpen, onClose }: ModelSettingsModalProps) {
  const initialDraft = readSavedModelDraft();
  const [provider, setProvider] = useState<ProviderId>(initialDraft.provider);
  const [modelName, setModelName] = useState(initialDraft.modelName);
  const [apiKey, setApiKey] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  if (!isOpen) return null;

  const activeProvider = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const handleSave = () => {
    try {
      window.localStorage.setItem(
        MODEL_DRAFT_STORAGE_KEY,
        JSON.stringify({ provider, modelName: modelName.trim() || activeProvider.defaultModel }),
      );
    } catch {
      // Ignore storage write errors in restricted environments.
    }
    setSavedNotice(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="模型与 API Key 配置"
      data-testid="model-settings-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--ct-border-strong)] bg-[var(--ct-surface)] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--ct-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--ct-text)]">配置大模型 API Key</h2>
          </div>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="关闭模型配置弹窗"
            onPress={onClose}
            className="h-7 w-7"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-[var(--ct-text-2)]">
          当前处于 <strong>免 API Key 演示模式</strong>
          ，无需填写 Key 即可完整体验 3 套精选 CS 交互实验与预置记忆图谱。配置任意模型后可在
          Milestone 2 无缝切换至实时 Pi 私教。
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ct-text-2)]">
              模型提供商
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PROVIDERS.map((item) => (
                <Button
                  key={item.id}
                  size="sm"
                  variant={provider === item.id ? 'primary' : 'outline'}
                  onPress={() => {
                    setProvider(item.id);
                    setModelName(item.defaultModel);
                    setSavedNotice(false);
                  }}
                  className="h-7 rounded-lg px-2.5 text-xs"
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="model-name-input"
              className="mb-1 block text-xs font-medium text-[var(--ct-text-2)]"
            >
              模型名称
            </label>
            <input
              id="model-name-input"
              type="text"
              value={modelName}
              onChange={(e) => {
                setModelName(e.target.value);
                setSavedNotice(false);
              }}
              placeholder={activeProvider.placeholder}
              className="h-9 w-full rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 text-xs text-[var(--ct-text)] focus:border-[var(--ct-accent)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="api-key-input"
              className="mb-1 block text-xs font-medium text-[var(--ct-text-2)]"
            >
              API Key（本地 Ollama 可留空）
            </label>
            <input
              id="api-key-input"
              type="password"
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setSavedNotice(false);
              }}
              placeholder="sk-..."
              className="h-9 w-full rounded-lg border border-[var(--ct-border)] bg-[var(--ct-surface-2)] px-3 text-xs text-[var(--ct-text)] focus:border-[var(--ct-accent)] focus:outline-none"
            />
          </div>
        </div>

        {savedNotice ? (
          <p
            data-testid="settings-saved-notice"
            className="mt-3 rounded-lg border border-[var(--ct-teal)]/30 bg-[var(--ct-teal-soft)] px-3 py-2 text-xs text-[var(--ct-teal)]"
          >
            已暂存本地配置（{activeProvider.label} · {modelName || activeProvider.defaultModel}
            ）。实时 Pi 流式对话引擎将在 Milestone 2 激活。
          </p>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button size="sm" variant="ghost" onPress={onClose}>
            继续免 Key 体验
          </Button>
          <Button size="sm" variant="primary" onPress={handleSave}>
            暂存配置
          </Button>
        </div>
      </div>
    </div>
  );
}
