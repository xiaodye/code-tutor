import type { ModelConfig, ModelProvider } from '@warm-tutor/shared';
import type { Api, Model } from '@earendil-works/pi-ai';
import { piModels } from './pi-runtime.js';

interface ProviderDefaults {
  api: Api;
  baseUrl: string;
  reasoning: boolean;
}

const PROVIDER_DEFAULTS: Record<ModelProvider, ProviderDefaults> = {
  openai: {
    api: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    reasoning: true,
  },
  anthropic: {
    api: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    reasoning: true,
  },
  google: {
    api: 'google-generative-ai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    reasoning: true,
  },
  deepseek: {
    api: 'openai-completions',
    baseUrl: 'https://api.deepseek.com',
    reasoning: true,
  },
};

/** 未命中 Pi 内置模型目录时的默认最大输出 Token 上限（与 Pi 32K 常规上限对齐，避免长课件被 8K 截断） */
export const DEFAULT_FALLBACK_MAX_TOKENS = 32_768;

/**
 * 产品承诺保留的 DeepSeek 模型别名：仅复用 Pi 内置模型的元数据，不改变用户实际请求的模型 ID。
 * 已进入 Pi 目录的旧别名（如 `deepseek-flash`）不再保留；指向已删除模型的无效别名已清理。
 */
const MODEL_BUILTIN_ALIAS_MAP: Partial<Record<ModelProvider, Record<string, string>>> = {
  deepseek: {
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
 * 将用户模型配置转换为 Pi 1.x 可执行的 Model：先查询 Pi 内置模型目录，目录未收录时构造产品回退元数据。
 * @param config 模型提供商、名称与可选自定义接口地址
 * @returns
 */
export function resolvePiModel(config: ModelConfig): Model<Api> {
  const defaults = PROVIDER_DEFAULTS[config.provider];
  if (!defaults) {
    throw new Error(`不支持的模型提供商：${config.provider}`);
  }

  const builtin = piModels.getModel(config.provider, config.model);
  if (builtin) {
    return config.baseUrl ? { ...builtin, baseUrl: config.baseUrl } : builtin;
  }

  const aliasTarget = MODEL_BUILTIN_ALIAS_MAP[config.provider]?.[config.model.trim().toLowerCase()];
  if (aliasTarget) {
    const aliasedBuiltin = piModels.getModel(config.provider, aliasTarget);
    if (aliasedBuiltin) {
      return {
        ...aliasedBuiltin,
        id: config.model,
        name: config.model,
        ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
      };
    }
  }

  return {
    id: config.model,
    name: config.model,
    api: defaults.api,
    provider: config.provider,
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
 * 解析模型请求所需的 API Key：只使用当前用户请求配置中的 Key，不依赖服务器环境变量或本地占位 Key。
 * @param config 模型配置
 * @returns
 */
export function resolvePiApiKey(config: ModelConfig): string | undefined {
  return config.apiKey;
}
