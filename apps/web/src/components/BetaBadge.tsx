import type { ReactNode } from 'react';

interface BetaBadgeProps {
  /** 稳定测试标识，供 e2e 定位图谱页或导航入口的 Beta 标记 */
  testId: string;
  /** 紧凑图标条使用更小的字号，默认用于常规按钮与工具栏 */
  size?: 'sm' | 'xs';
  /** 追加定位或布局类名（如图标条上的绝对定位） */
  className?: string;
  /** 悬浮提示文案 */
  title?: string;
  /** 徽标文案，默认 Beta */
  children?: ReactNode;
}

const SIZE_CLASSES = {
  sm: 'px-1.5 text-[10px] leading-4',
  xs: 'px-1 font-mono text-[9px] leading-3',
} as const;

/** 知识图谱 Beta 统一徽标；图谱页与侧边栏入口共用同一视觉样式。 */
export function BetaBadge({
  testId,
  size = 'sm',
  className,
  title,
  children = 'Beta',
}: BetaBadgeProps) {
  return (
    <span
      data-testid={testId}
      title={title}
      className={`inline-flex shrink-0 items-center rounded-full border border-(--ct-border) bg-(--ct-surface-2) font-medium text-(--ct-text-3) ${SIZE_CLASSES[size]}${className ? ` ${className}` : ''}`}
    >
      {children}
    </span>
  );
}
