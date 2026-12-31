import {
  providerRequiresApiKey,
  type ModelConfig,
  type ModelConfigResponse,
  type ModelProvider,
  type PublicModelConfig,
  type SaveModelConfigInput,
} from '@warm-tutor/shared';
import type {
  ModelConfigRepository,
  UserModelConfigRow,
} from '../repositories/model-config.repository.js';
import { decryptSecret, encryptSecret, getSecretLast4 } from '../security/crypto.js';

/** 模型配置业务错误 */
export class ModelConfigError extends Error {
  /** HTTP 状态码 */
  readonly status: 400;
  /** 机器可读错误码 */
  readonly code: 'API_KEY_REQUIRED' | 'MODEL_CONFIG_REQUIRED';

  constructor(code: 'API_KEY_REQUIRED' | 'MODEL_CONFIG_REQUIRED', message: string) {
    super(message);
    this.name = 'ModelConfigError';
    this.status = 400;
    this.code = code;
  }
}

/** 按用户加密管理大模型配置的业务服务接口 */
export interface ModelConfigService {
  /** 查询指定用户的脱敏模型配置响应 */
  getPublicConfig(userId: string): Promise<ModelConfigResponse>;
  /** 仅限后端内部使用：读取并解密指定用户的完整模型配置 */
  getDecryptedConfig(userId: string): Promise<ModelConfig | null>;
  /** 保存或更新指定用户的模型配置（同提供商留空 Key 自动保留原加密 Key） */
  saveConfig(userId: string, input: SaveModelConfigInput): Promise<PublicModelConfig>;
  /** 删除指定用户的模型配置记录 */
  deleteConfig(userId: string): Promise<boolean>;
}

function toPublicModelConfig(row: UserModelConfigRow): PublicModelConfig {
  return {
    provider: row.provider as ModelProvider,
    model: row.model,
    ...(row.baseUrl ? { baseUrl: row.baseUrl } : {}),
    hasApiKey: Boolean(row.apiKeyCiphertext),
    apiKeyLast4: row.apiKeyLast4 ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 创建按用户加密存储大模型配置的业务服务。
 * @param repo 用户模型配置仓储
 * @param encryptionKey 32 字节对称加密主密钥
 * @returns
 */
export function createModelConfigService(
  repo: ModelConfigRepository,
  encryptionKey: Buffer,
): ModelConfigService {
  return {
    async getPublicConfig(userId) {
      const row = await repo.findByUserId(userId);
      if (!row) {
        return { configured: false };
      }
      return {
        configured: true,
        config: toPublicModelConfig(row),
      };
    },

    async getDecryptedConfig(userId) {
      const row = await repo.findByUserId(userId);
      if (!row) return null;

      const apiKey = row.apiKeyCiphertext
        ? decryptSecret(row.apiKeyCiphertext, encryptionKey)
        : undefined;
      return {
        provider: row.provider as ModelProvider,
        model: row.model,
        ...(row.baseUrl ? { baseUrl: row.baseUrl } : {}),
        ...(apiKey ? { apiKey } : {}),
      };
    },

    async saveConfig(userId, input) {
      const existing = await repo.findByUserId(userId);
      const trimmedKey = input.apiKey?.trim() ?? '';
      const baseUrl = input.baseUrl?.trim() ? input.baseUrl.trim() : null;
      const sameProvider = existing?.provider === input.provider;
      const requiresKey = providerRequiresApiKey(input.provider);

      let apiKeyCiphertext: string | null = null;
      let apiKeyLast4: string | null = null;

      if (trimmedKey) {
        apiKeyCiphertext = encryptSecret(trimmedKey, encryptionKey);
        apiKeyLast4 = getSecretLast4(trimmedKey);
      } else if (sameProvider && existing?.apiKeyCiphertext) {
        apiKeyCiphertext = existing.apiKeyCiphertext;
        apiKeyLast4 = existing.apiKeyLast4;
      } else if (requiresKey) {
        throw new ModelConfigError('API_KEY_REQUIRED', `请填写 ${input.provider} 的 API Key`);
      }

      const saved = await repo.upsert({
        userId,
        provider: input.provider,
        model: input.model.trim(),
        baseUrl,
        apiKeyCiphertext,
        apiKeyLast4,
      });

      return toPublicModelConfig(saved);
    },

    async deleteConfig(userId) {
      return repo.deleteByUserId(userId);
    },
  };
}
