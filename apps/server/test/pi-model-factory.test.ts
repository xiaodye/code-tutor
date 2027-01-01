import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FALLBACK_MAX_TOKENS,
  resolvePiApiKey,
  resolvePiModel,
} from '../src/agent/pi-model-factory.js';
import { piModels } from '../src/agent/pi-runtime.js';

describe('piModels runtime', () => {
  it('registers only the four supported providers', () => {
    expect(piModels.getProviders().map((provider) => provider.id)).toEqual([
      'openai',
      'anthropic',
      'google',
      'deepseek',
    ]);
  });

  it('does not resolve ambient server environment variables as user credentials', async () => {
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'sk-env-should-not-be-used';
    try {
      expect(await piModels.getAuth('openai')).toBeUndefined();
      expect(await piModels.getAvailable('openai')).toEqual([]);
    } finally {
      if (previous === undefined) {
        delete process.env.OPENAI_API_KEY;
      } else {
        process.env.OPENAI_API_KEY = previous;
      }
    }
  });
});

describe('resolvePiModel', () => {
  it('reuses the Pi 1.x builtin model metadata when the catalog contains the requested model', () => {
    const registered = piModels.getModel('openai', 'gpt-4.1');
    const model = resolvePiModel({
      provider: 'openai',
      model: 'gpt-4.1',
      apiKey: 'sk-test',
    });

    expect(registered).toBeDefined();
    expect(model).toBe(registered);
  });

  it('overrides only the base URL when a builtin model is configured with a custom endpoint', () => {
    const registered = piModels.getModel('google', 'gemini-2.5-pro');
    const model = resolvePiModel({
      provider: 'google',
      model: 'gemini-2.5-pro',
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'sk-test',
    });

    expect(registered).toBeDefined();
    expect(model.id).toBe(registered!.id);
    expect(model.provider).toBe('google');
    expect(model.api).toBe(registered!.api);
    expect(model.contextWindow).toBe(registered!.contextWindow);
    expect(model.maxTokens).toBe(registered!.maxTokens);
    expect(model.reasoning).toBe(registered!.reasoning);
    expect(model.baseUrl).toBe('https://proxy.example.com/v1');
  });

  it('keeps DeepSeek aliases only for catalog models that still exist and preserves the requested id', () => {
    const flash = resolvePiModel({
      provider: 'deepseek',
      model: 'deepseek-flash',
      apiKey: 'sk-test',
    });
    expect(flash).toBe(piModels.getModel('deepseek', 'deepseek-flash'));
    expect(piModels.getModel('deepseek', 'deepseek-v4-flash')).toBeUndefined();

    const proAlias = resolvePiModel({
      provider: 'deepseek',
      model: 'deepseek-pro',
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'sk-test',
    });
    const proTarget = piModels.getModel('deepseek', 'deepseek-v4-pro');
    expect(proTarget).toBeDefined();
    expect(proAlias.id).toBe('deepseek-pro');
    expect(proAlias.name).toBe('deepseek-pro');
    expect(proAlias.provider).toBe('deepseek');
    expect(proAlias.contextWindow).toBe(proTarget!.contextWindow);
    expect(proAlias.maxTokens).toBe(proTarget!.maxTokens);
    expect(proAlias.baseUrl).toBe('https://proxy.example.com/v1');
  });

  it('builds explicit product fallback metadata for models missing from the Pi catalog', () => {
    const customOpenAi = resolvePiModel({
      provider: 'openai',
      model: 'custom-proxy-model',
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'sk-test',
    });
    expect(customOpenAi).toMatchObject({
      id: 'custom-proxy-model',
      name: 'custom-proxy-model',
      provider: 'openai',
      api: 'openai-responses',
      baseUrl: 'https://proxy.example.com/v1',
      reasoning: true,
      input: ['text'],
      contextWindow: 128_000,
      maxTokens: DEFAULT_FALLBACK_MAX_TOKENS,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    });

    const customGoogle = resolvePiModel({
      provider: 'google',
      model: 'gemini-custom-preview',
      apiKey: 'sk-test',
    });
    expect(customGoogle.provider).toBe('google');
    expect(customGoogle.api).toBe('google-generative-ai');
    expect(customGoogle.baseUrl).toBe('https://generativelanguage.googleapis.com/v1beta');
    expect(customGoogle.maxTokens).toBe(DEFAULT_FALLBACK_MAX_TOKENS);

    const deepseekReasoner = resolvePiModel({
      provider: 'deepseek',
      model: 'deepseek-reasoner',
      apiKey: 'sk-test',
    });
    expect(deepseekReasoner.maxTokens).toBe(DEFAULT_FALLBACK_MAX_TOKENS);
  });

  it('keeps the legacy 8192 maxTokens ceiling for deepseek-chat to avoid upstream parameter rejection', () => {
    const legacyDeepseek = resolvePiModel({
      provider: 'deepseek',
      model: 'deepseek-chat',
      apiKey: 'sk-test',
    });

    expect(legacyDeepseek.maxTokens).toBe(8_192);
  });

  it('rejects providers outside the shared four-provider enum', () => {
    expect(() =>
      resolvePiModel({ provider: 'ollama' as never, model: 'qwen2.5-coder:14b' }),
    ).toThrow('不支持的模型提供商：ollama');
    expect(() =>
      resolvePiModel({ provider: 'gemini' as never, model: 'gemini-2.5-pro', apiKey: 'sk-test' }),
    ).toThrow('不支持的模型提供商：gemini');
  });
});

describe('resolvePiApiKey', () => {
  it('uses only the current user request API key without local model placeholder fallbacks', () => {
    expect(resolvePiApiKey({ provider: 'openai', model: 'gpt-4.1', apiKey: 'sk-configured' })).toBe(
      'sk-configured',
    );
    expect(
      resolvePiApiKey({ provider: 'google', model: 'gemini-2.5-pro', apiKey: 'sk-google' }),
    ).toBe('sk-google');
    expect(resolvePiApiKey({ provider: 'openai', model: 'gpt-4.1' })).toBeUndefined();
  });
});
