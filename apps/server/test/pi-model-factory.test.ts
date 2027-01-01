import { getModel } from '@mariozechner/pi-ai';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FALLBACK_MAX_TOKENS,
  resolvePiApiKey,
  resolvePiModel,
} from '../src/agent/pi-model-factory.js';

describe('resolvePiModel', () => {
  it('maps deepseek-flash alias while preserving requested model id', () => {
    const model = resolvePiModel({
      provider: 'deepseek',
      model: 'deepseek-flash',
      apiKey: 'sk-test',
    });

    expect(model.id).toBe('deepseek-flash');
    expect(model.name).toBe('deepseek-flash');
    expect(model.provider).toBe('deepseek');
  });

  it('maps deepseek-pro alias and preserves custom baseUrl override', () => {
    const model = resolvePiModel({
      provider: 'deepseek',
      model: 'deepseek-pro',
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'sk-test',
    });

    expect(model.id).toBe('deepseek-pro');
    expect(model.baseUrl).toBe('https://proxy.example.com/v1');
  });

  it('resolves Google Gemini models directly through the google provider without name translation', () => {
    const model = resolvePiModel({
      provider: 'google',
      model: 'gemini-2.5-pro',
      apiKey: 'sk-test',
    });

    expect(model.provider).toBe('google');
    expect(model.id).toBe('gemini-2.5-pro');
    expect(model.api).toBe('google-generative-ai');
  });

  it('uses elevated fallback maxTokens for unlisted modern models across providers', () => {
    const deepseekReasoner = resolvePiModel({
      provider: 'deepseek',
      model: 'deepseek-reasoner',
      apiKey: 'sk-test',
    });
    const customOpenAi = resolvePiModel({
      provider: 'openai',
      model: 'custom-proxy-model',
      apiKey: 'sk-test',
    });
    const customGoogle = resolvePiModel({
      provider: 'google',
      model: 'gemini-custom-preview',
      apiKey: 'sk-test',
    });

    expect(deepseekReasoner.maxTokens).toBe(DEFAULT_FALLBACK_MAX_TOKENS);
    expect(customOpenAi.maxTokens).toBe(DEFAULT_FALLBACK_MAX_TOKENS);
    expect(customGoogle.maxTokens).toBe(DEFAULT_FALLBACK_MAX_TOKENS);
    expect(customGoogle.provider).toBe('google');
  });

  it('keeps legacy 8192 maxTokens ceiling for deepseek-chat to avoid upstream parameter rejection', () => {
    const legacyDeepseek = resolvePiModel({
      provider: 'deepseek',
      model: 'deepseek-chat',
      apiKey: 'sk-test',
    });

    expect(legacyDeepseek.maxTokens).toBe(8_192);
  });

  it('preserves registered model identity from the pi-ai registry', () => {
    const registered = getModel('openai', 'gpt-4.1');
    const model = resolvePiModel({
      provider: 'openai',
      model: 'gpt-4.1',
      apiKey: 'sk-test',
    });

    expect(model).toBe(registered);
  });

  it('uses only the configured API key without local model placeholder fallbacks', () => {
    expect(resolvePiApiKey({ provider: 'openai', model: 'gpt-4.1', apiKey: 'sk-configured' })).toBe(
      'sk-configured',
    );
    expect(
      resolvePiApiKey({ provider: 'google', model: 'gemini-2.5-pro', apiKey: 'sk-google' }),
    ).toBe('sk-google');
    expect(resolvePiApiKey({ provider: 'openai', model: 'gpt-4.1' })).toBeUndefined();
  });
});
