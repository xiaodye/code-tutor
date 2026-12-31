/**
 * 校验并净化认证成功后的回跳路径，仅允许站内安全相对路径以防止开放重定向攻击。
 * @param raw URL 查询参数中的原始 redirect 值
 * @param fallback 校验失败或缺失时的默认回跳路径
 * @returns
 */
export function sanitizeRedirectPath(raw: string | undefined | null, fallback = '/app'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//')) return fallback;
  if (trimmed.startsWith('/\\')) return fallback;
  if (/[\r\n\t\\]/.test(trimmed)) return fallback;
  if (trimmed === '/login' || trimmed.startsWith('/login?')) return fallback;
  return trimmed;
}
