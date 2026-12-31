import { z } from 'zod';
import { ModelProviderSchema, type ModelProvider } from './chat.js';

/** 判断指定模型提供商是否必须配置 API Key（本地 Ollama 允许留空） */
export function providerRequiresApiKey(provider: ModelProvider): boolean {
  return provider !== 'ollama';
}

/** 保存用户模型配置请求入参 Schema（PUT /api/model-config） */
export const SaveModelConfigInputSchema = z.object({
  /** 目标模型提供商标识 */
  provider: ModelProviderSchema,
  /** 具体模型名称 */
  model: z.string().trim().min(1, '请填写模型名称').max(160),
  /** 可选自定义兼容接口地址（传空字符串或省略时清除） */
  baseUrl: z.union([z.string().trim().url('请输入合法的 Base URL'), z.literal('')]).optional(),
  /** 可选明文 API Key（仅提交至服务端加密落库；同提供商编辑时留空则保留原加密 Key） */
  apiKey: z.string().trim().max(512).optional(),
});
/** 保存用户模型配置请求入参 */
export type SaveModelConfigInput = z.infer<typeof SaveModelConfigInputSchema>;

/** 服务端返回的脱敏模型配置视图 Schema（绝不含明文 apiKey 或密文） */
export const PublicModelConfigSchema = z.object({
  /** 模型提供商标识 */
  provider: ModelProviderSchema,
  /** 模型名称 */
  model: z.string().min(1),
  /** 可选自定义兼容接口地址 */
  baseUrl: z.string().url().optional(),
  /** 是否已在服务端加密存储 API Key */
  hasApiKey: z.boolean(),
  /** 已存储 API Key 的末 4 位脱敏掩码（无 Key 时为 null） */
  apiKeyLast4: z.string().nullable(),
  /** 配置最近更新时间（ISO-8601 UTC 字符串） */
  updatedAt: z.string(),
});
/** 服务端返回的脱敏模型配置视图 */
export type PublicModelConfig = z.infer<typeof PublicModelConfigSchema>;

/** `GET /api/model-config` 查询响应 Schema */
export const ModelConfigResponseSchema = z.discriminatedUnion('configured', [
  z.object({
    /** 当前用户尚未保存模型配置 */
    configured: z.literal(false),
  }),
  z.object({
    /** 当前用户已保存模型配置 */
    configured: z.literal(true),
    /** 脱敏模型配置视图 */
    config: PublicModelConfigSchema,
  }),
]);
/** `GET /api/model-config` 查询响应 */
export type ModelConfigResponse = z.infer<typeof ModelConfigResponseSchema>;
