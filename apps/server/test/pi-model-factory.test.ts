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
    const ollamaModel = resolvePiModel({
      provider: 'ollama',
      model: 'qwen2.5-coder:14b',
    });

    expect(deepseekReasoner.maxTokens).toBe(DEFAULT_FALLBACK_MAX_TOKENS);
    expect(customOpenAi.maxTokens).toBe(DEFAULT_FALLBACK_MAX_TOKENS);
    expect(ollamaModel.maxTokens).toBe(DEFAULT_FALLBACK_MAX_TOKENS);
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

  it('uses configured API keys and only supplies the local Ollama placeholder fallback', () => {
    expect(resolvePiApiKey({ provider: 'openai', model: 'gpt-4.1', apiKey: 'sk-configured' })).toBe(
      'sk-configured',
    );
    expect(resolvePiApiKey({ provider: 'ollama', model: 'qwen2.5-coder:14b' })).toBe(
      'ollama-local',
    );
    expect(resolvePiApiKey({ provider: 'openai', model: 'gpt-4.1' })).toBeUndefined();
  });
});
