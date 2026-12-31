import type { PersistStorage } from 'zustand/middleware';

/** 旧版偏好格式适配选项 */
export interface LegacyPersistStorageOptions<Persisted> {
  /** 将原始存储字符串解码为持久化状态；返回 null 表示回退默认值 */
  decode: (raw: string) => Persisted | null;
  /** 将持久化状态编码为旧版存储字符串 */
  encode: (state: Persisted) => string;
}

/**
 * 创建带浏览器存储访问保护的 PersistStorage 适配器，保持既有 localStorage 键与数据格式。
 * 服务端不访问存储；读取失败回退默认值；写入失败不影响内存状态。
 * @param options 旧版格式的编解码器
 * @returns
 */
export function createLegacyPersistStorage<Persisted>(
  options: LegacyPersistStorageOptions<Persisted>,
): PersistStorage<Persisted> {
  return {
    getItem: (name) => {
      if (typeof window === 'undefined') return null;
      try {
        const raw = window.localStorage.getItem(name);
        if (raw === null) return null;
        const state = options.decode(raw);
        return state === null ? null : { state, version: 0 };
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(name, options.encode(value.state));
      } catch {
        // 忽略隐私模式或受限环境的存储写入异常
      }
    },
    removeItem: (name) => {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.removeItem(name);
      } catch {
        // 忽略受限环境的存储删除异常
      }
    },
  };
}
