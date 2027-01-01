import type { StreamFn } from '@earendil-works/pi-agent-core';
import { createModels, type AuthContext, type Models } from '@earendil-works/pi-ai';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek';
import { googleProvider } from '@earendil-works/pi-ai/providers/google';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';

/** 用户模型请求只接受显式注入的用户 API Key，不解析服务器环境变量或本机凭证文件 */
const NO_AMBIENT_AUTH: AuthContext = {
  env: async () => undefined,
  fileExists: async () => false,
};

/**
 * 进程级 Pi 1.x `Models` 集合：只注册 WarmTutor 支持的 OpenAI、Anthropic、Google、DeepSeek 四个 Provider，
 * 统一负责模型目录、Provider 协议、鉴权解析与流式调度。
 */
export const piModels: Models = (() => {
  const models = createModels({ authContext: NO_AMBIENT_AUTH });
  for (const provider of [
    openaiProvider(),
    anthropicProvider(),
    googleProvider(),
    deepseekProvider(),
  ]) {
    models.setProvider(provider);
  }
  return models;
})();

/**
 * 绑定同一个 `Models` 集合得到的默认模型流函数，主对话与独立课件子调用共用。
 * @param model 目标 Pi 模型
 * @param context Pi 1.x 归一化 transcript 上下文
 * @param options 可选流式调用参数
 * @returns Pi 原生助手消息事件流
 */
export const defaultPiStreamFn: StreamFn = piModels.streamSimple.bind(piModels);
