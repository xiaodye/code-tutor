import type { ModelConfig, ModelProvider } from '@code-tutor/shared';
import { getModel, type Api, type KnownProvider, type Model } from '@mariozechner/pi-ai';

interface ProviderDefaults {
  piProvider: string;
  api: Api;
  baseUrl: string;
  reasoning: boolean;
}

const PROVIDER_DEFAULTS: Record<ModelProvider, ProviderDefaults> = {
  openai: {
    piProvider: 'openai',
    api: 'openai-completions',
    baseUrl: 'https://api.openai.com/v1',
    reasoning: true,
  },
  anthropic: {
    piProvider: 'anthropic',
    api: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    reasoning: true,
  },
  gemini: {
    piProvider: 'google',
    api: 'google-generative-ai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    reasoning: true,
  },
  deepseek: {
    piProvider: 'deepseek',
    api: 'openai-completions',
    baseUrl: 'https://api.deepseek.com',
    reasoning: true,
  },
  ollama: {
    piProvider: 'ollama',
    api: 'openai-completions',
    baseUrl: 'http://127.0.0.1:11434/v1',
    reasoning: false,
  },
};

const KNOWN_PI_PROVIDER_MAP: Partial<Record<ModelProvider, KnownProvider>> = {
  openai: 'openai',
  anthropic: 'anthropic',
  gemini: 'google',
  deepseek: 'deepseek',
};

/**
 * 将前端传入的模型配置解析为 `@mariozechner/pi-ai` 可执行的标准 Model 对象。
 * 优先复用 pi-ai 内置模型元数据；未内置的模型（如本地 Ollama 或最新型号）自动构造兼容定义。
 * @param config 模型提供商、名称与可选自定义接口地址
 * @returns
 */
export function resolvePiModel(config: ModelConfig): Model<Api> {
  const defaults = PROVIDER_DEFAULTS[config.provider];
  const knownProvider = KNOWN_PI_PROVIDER_MAP[config.provider];

  if (knownProvider) {
    try {
      const builtin = (
        getModel as (provider: KnownProvider, modelId: string) => Model<Api> | undefined
      )(knownProvider, config.model);
      if (builtin) {
        return config.baseUrl ? { ...builtin, baseUrl: config.baseUrl } : builtin;
      }
    } catch {
      // Unknown model id for known provider falls back to custom descriptor below.
    }
  }

  return {
    id: config.model,
    name: config.model,
    api: defaults.api,
    provider: defaults.piProvider,
    baseUrl: config.baseUrl ?? defaults.baseUrl,
    reasoning: defaults.reasoning,
    input: ['text'],
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    },
    contextWindow: 128_000,
    maxTokens: 8_192,
  };
}
