/**
 * 服务端查询键工厂：集中定义资源命名空间与用户隔离规则。
 * 私有资源键必须携带用户标识，公共资源不带；调用点不得自行拼接字符串。
 */
export const queryKeys = {
  /** 健康检查（公共资源，不按用户隔离） */
  health: ['health'] as const,
  /** 指定用户的脱敏模型配置查询键 */
  modelConfig: (userId: string) => ['model-config', userId] as const,
  /** 指定用户的学习会话列表查询键 */
  sessions: (userId: string) => ['sessions', userId] as const,
};
