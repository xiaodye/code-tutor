/**
 * 从登录邮箱提取界面展示的用户名，隐藏邮箱域名部分。
 * @param email 登录邮箱
 * @returns 邮箱本地部分；邮箱格式不完整时原样返回
 */
export function getAccountDisplayName(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex <= 0) return email;
  return email.slice(0, atIndex);
}
