import type { LearningSession } from '@warm-tutor/shared';

/** 侧边栏个人会话时间分组枚举 */
export type SessionTimeGroupKey = 'today' | 'last7days' | 'older';

/** 侧边栏按时间分组后的单个会话分组 */
export interface GroupedSessionsSection {
  /** 分组稳定标识 */
  key: SessionTimeGroupKey;
  /** 面向用户展示的中文分组标题 */
  label: string;
  /** 该分组内按最近更新时间倒序排列的会话列表 */
  sessions: LearningSession[];
}

const GROUP_LABELS: Record<SessionTimeGroupKey, string> = {
  today: '今天',
  last7days: '近 7 天',
  older: '更早',
};

const GROUP_ORDER: SessionTimeGroupKey[] = ['today', 'last7days', 'older'];

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * 将学习会话列表按本地日期划分为「今天 / 近 7 天 / 更早」三个非空分组，组内保持更新时间倒序。
 * @param sessions 个人学习会话列表
 * @param now 可选基准时间（默认当前时间）
 * @returns 仅包含非空分组的有序分组数组
 */
export function groupSessionsByTime(
  sessions: LearningSession[],
  now: Date = new Date(),
): GroupedSessionsSection[] {
  const todayStart = startOfLocalDay(now);
  const sevenDaysAgoStart = todayStart - 6 * 24 * 60 * 60 * 1000;

  const buckets: Record<SessionTimeGroupKey, LearningSession[]> = {
    today: [],
    last7days: [],
    older: [],
  };

  const sorted = [...sessions].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  for (const session of sorted) {
    const updatedMs = new Date(session.updatedAt).getTime();
    if (Number.isNaN(updatedMs) || updatedMs >= todayStart) {
      buckets.today.push(session);
    } else if (updatedMs >= sevenDaysAgoStart) {
      buckets.last7days.push(session);
    } else {
      buckets.older.push(session);
    }
  }

  return GROUP_ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
    key,
    label: GROUP_LABELS[key],
    sessions: buckets[key],
  }));
}

/**
 * 将会话最近更新时间格式化为紧凑的中文相对时间标签。
 * @param iso ISO-8601 时间戳字符串
 * @param now 可选基准时间（默认当前时间）
 * @returns 面向侧边栏展示的相对时间字符串（如“刚刚”“12 分钟前”“昨天”“12/28”）
 */
export function formatRelativeSessionTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const timeMs = date.getTime();
  if (Number.isNaN(timeMs)) return '';

  const diffMs = Math.max(0, now.getTime() - timeMs);
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) return '刚刚';
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;

  const todayStart = startOfLocalDay(now);
  const yesterdayStart = todayStart - 24 * 60 * 60 * 1000;

  if (timeMs >= todayStart) {
    const diffHours = Math.floor(diffMs / 3_600_000);
    return `${diffHours} 小时前`;
  }
  if (timeMs >= yesterdayStart) {
    return '昨天';
  }

  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${month}/${day}`;
}
