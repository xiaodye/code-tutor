import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 集成测试共用同一数据库；多个测试文件并发执行 ensureSchema 的 DDL 会与 DML 互相死锁。
    // 文件级串行可保持真实 PG/Redis 接缝，同时让全新库上的 CI 结果稳定。
    fileParallelism: false,
  },
});
