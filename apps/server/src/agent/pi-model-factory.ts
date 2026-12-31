import type { ModelConfig, ModelProvider } from '@warm-tutor/shared';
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

/** 未命中 pi-ai 内置注册表时的默认最大输出 Token 上限（与 pi-ai 32K 常规上限对齐，避免长课件被 8K 截断） */
export const DEFAULT_FALLBACK_MAX_TOKENS = 32_768;

/**
 * 已知提供商的官方模型别名映射：映射到 pi-ai 内置模型以复用完整元数据（如 contextWindow、maxTokens、compat），
 * 同时保留用户原始传入的模型 ID 发送给上游 API。
 */
const MODEL_BUILTIN_ALIAS_MAP: Partial<Record<ModelProvider, Record<string, string>>> = {
  deepseek: {
    'deepseek-flash': 'deepseek-v4-flash',
    'deepseek-pro': 'deepseek-v4-pro',
  },
};

/** 已知存在更低硬性输出上限的旧版模型（按 provider + 小写模型 ID 匹配，防止超出上游参数校验） */
const LEGACY_MAX_TOKENS_OVERRIDES: Partial<Record<ModelProvider, Record<string, number>>> = {
  deepseek: {
    'deepseek-chat': 8_192,
  },
};

/**
 * 根据提供商与模型名称解析回退描述符的默认最大输出 Token 上限。
 * @param provider 模型提供商标识
 * @param modelId 用户配置的模型名称
 * @returns 最大输出 Token 上限
 */
function resolveFallbackMaxTokens(provider: ModelProvider, modelId: string): number {
  const normalized = modelId.trim().toLowerCase();
  return LEGACY_MAX_TOKENS_OVERRIDES[provider]?.[normalized] ?? DEFAULT_FALLBACK_MAX_TOKENS;
}

/**
 * 将前端传入的模型配置解析为 `@mariozechner/pi-ai` 可执行的标准 Model 对象。
 * 优先复用 pi-ai 内置模型元数据（含官方别名映射）；未内置的模型（如本地 Ollama 或最新型号）自动构造兼容定义。
 * @param config 模型提供商、名称与可选自定义接口地址
 * @returns
 */
export function resolvePiModel(config: ModelConfig): Model<Api> {
  const defaults = PROVIDER_DEFAULTS[config.provider];
  const knownProvider = KNOWN_PI_PROVIDER_MAP[config.provider];

  if (knownProvider) {
    const lookupBuiltin = getModel as (
      provider: KnownProvider,
      modelId: string,
    ) => Model<Api> | undefined;
    try {
      const builtin = lookupBuiltin(knownProvider, config.model);
      if (builtin) {
        return config.baseUrl ? { ...builtin, baseUrl: config.baseUrl } : builtin;
      }

      const aliasTarget =
        MODEL_BUILTIN_ALIAS_MAP[config.provider]?.[config.model.trim().toLowerCase()];
      if (aliasTarget) {
        const aliasedBuiltin = lookupBuiltin(knownProvider, aliasTarget);
        if (aliasedBuiltin) {
          return {
            ...aliasedBuiltin,
            id: config.model,
            name: config.model,
            ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
          };
        }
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
    maxTokens: resolveFallbackMaxTokens(config.provider, config.model),
  };
}

/**
 * 解析 pi-ai 调用所需的 API Key：优先使用用户配置，本地 Ollama 缺省时回退占位 Key。
 * @param config 模型配置
 * @returns
 */
export function resolvePiApiKey(config: ModelConfig): string | undefined {
  return config.apiKey || (config.provider === 'ollama' ? 'ollama-local' : undefined);
}
