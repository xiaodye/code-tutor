/**
 * 解析直接值或基于当前值计算的函数式更新，供 store 动作复用。
 * @param previous 当前值
 * @param next 直接值或函数式更新
 * @returns
 */
export function resolveUpdater<T>(previous: T, next: T | ((previous: T) => T)): T {
  return typeof next === 'function' ? (next as (previous: T) => T)(previous) : next;
}
