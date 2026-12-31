import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as nodeScrypt,
  timingSafeEqual,
} from 'node:crypto';

/** AES-256-GCM 密文序列化版本前缀 */
const CIPHER_VERSION = 'v1';
/** AES-256-GCM 随机 IV 长度（字节） */
const GCM_IV_BYTES = 12;
/** AES-256-GCM 认证标签长度（字节） */
const GCM_AUTH_TAG_BYTES = 16;
/** AES-256 主密钥要求字节长度 */
export const ENCRYPTION_KEY_BYTES = 32;
/** scrypt 密码哈希随机盐长度（字节） */
const SCRYPT_SALT_BYTES = 16;
/** scrypt 派生密钥长度（字节） */
const SCRYPT_KEY_BYTES = 64;
/** 密码哈希序列化格式前缀 */
const PASSWORD_HASH_PREFIX = 'scrypt';

const HEX_64_RE = /^[0-9a-fA-F]{64}$/;
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function scryptAsync(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    nodeScrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * 解析并校验 32 字节对称加密主密钥（支持 64 位 hex 或标准 base64 编码）。
 * @param raw 原始环境变量字符串
 * @returns
 */
export function parseEncryptionKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('APP_ENCRYPTION_KEY is required and must be 32 bytes (64 hex chars or base64)');
  }

  if (HEX_64_RE.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  if (BASE64_RE.test(trimmed)) {
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length === ENCRYPTION_KEY_BYTES && decoded.toString('base64') === trimmed) {
      return decoded;
    }
  }

  throw new Error(
    `APP_ENCRYPTION_KEY must decode to exactly ${ENCRYPTION_KEY_BYTES} bytes (64 hex chars or standard base64)`,
  );
}

/**
 * 使用 AES-256-GCM 加密敏感明文字符串（每次生成随机 12 字节 IV，序列化格式 `v1:<iv>:<authTag>:<ciphertext>`）。
 * @param plaintext 待加密的明文字符串
 * @param key 32 字节对称加密主密钥
 * @returns
 */
export function encryptSecret(plaintext: string, key: Buffer): string {
  if (key.length !== ENCRYPTION_KEY_BYTES) {
    throw new Error(`Encryption key must be exactly ${ENCRYPTION_KEY_BYTES} bytes`);
  }
  const iv = randomBytes(GCM_IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    CIPHER_VERSION,
    iv.toString('base64'),
    authTag.toString('base64'),
    ciphertext.toString('base64'),
  ].join(':');
}

/**
 * 解密由 `encryptSecret` 生成的 AES-256-GCM 密文载荷。
 * @param payload 序列化密文字符串（`v1:<iv>:<authTag>:<ciphertext>`）
 * @param key 32 字节对称加密主密钥
 * @returns
 */
export function decryptSecret(payload: string, key: Buffer): string {
  if (key.length !== ENCRYPTION_KEY_BYTES) {
    throw new Error(`Encryption key must be exactly ${ENCRYPTION_KEY_BYTES} bytes`);
  }
  const parts = payload.split(':');
  const [version, ivB64, authTagB64, ciphertextB64] = parts;
  if (
    parts.length !== 4 ||
    version !== CIPHER_VERSION ||
    !ivB64 ||
    !authTagB64 ||
    ciphertextB64 === undefined
  ) {
    throw new Error('Invalid encrypted secret format');
  }

  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(authTagB64, 'base64');
  const ciphertext = Buffer.from(ciphertextB64, 'base64');

  if (iv.length !== GCM_IV_BYTES || authTag.length !== GCM_AUTH_TAG_BYTES) {
    throw new Error('Invalid encrypted secret metadata length');
  }

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

/**
 * 提取敏感密钥末尾 4 位用于前端脱敏掩码展示（长度不足 4 位时返回原字符串）。
 * @param secret 敏感密钥明文
 * @returns
 */
export function getSecretLast4(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return '';
  return trimmed.slice(-4);
}

/**
 * 使用 Node 内置 `crypto.scrypt` 与随机 16 字节盐计算密码哈希。
 * @param password 明文密码
 * @returns
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derived = await scryptAsync(password, salt, SCRYPT_KEY_BYTES);
  return `${PASSWORD_HASH_PREFIX}:${salt.toString('hex')}:${derived.toString('hex')}`;
}

/**
 * 使用恒定时间比较 `crypto.timingSafeEqual` 校验明文密码与已存 `scrypt` 哈希。
 * @param password 待校验的明文密码
 * @param storedHash 数据库存储的 `scrypt:<saltHex>:<hashHex>` 哈希
 * @returns
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== PASSWORD_HASH_PREFIX) {
    return false;
  }
  const saltHex = parts[1];
  const expectedHex = parts[2];
  if (!saltHex || !expectedHex) {
    return false;
  }
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (salt.length === 0 || expected.length !== SCRYPT_KEY_BYTES) {
    return false;
  }
  const derived = await scryptAsync(password, salt, expected.length);
  return timingSafeEqual(derived, expected);
}

/**
 * 生成 32 字节密码学安全的随机 Session Token（base64url 编码，用于 HttpOnly Cookie）。
 * @returns
 */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * 对原始 Session Token 计算 SHA-256 hex 摘要（数据库仅存储此哈希，绝不存储原始 Token）。
 * @param token 原始 Session Token
 * @returns
 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
