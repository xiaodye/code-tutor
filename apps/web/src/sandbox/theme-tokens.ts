import type { ThemeMode } from '@warm-tutor/shared';

/** 宿主与安全交互沙箱同步共享的明暗主题 CSS 变量表 */
export const SANDBOX_THEME_VARS: Record<ThemeMode, Record<string, string>> = {
  dark: {
    '--ct-bg': '#111214',
    '--ct-surface': '#17181b',
    '--ct-surface-2': '#1f2126',
    '--ct-surface-3': '#282a30',
    '--ct-border': 'rgba(237, 237, 239, 0.08)',
    '--ct-border-strong': 'rgba(237, 237, 239, 0.15)',
    '--ct-text': '#ededef',
    '--ct-text-2': '#a1a1a9',
    '--ct-text-3': '#85858e',
    '--ct-accent': '#3b66df',
    '--ct-accent-hover': '#4772eb',
    '--ct-accent-ink': '#7da1ff',
    '--ct-accent-soft': 'rgba(79, 124, 255, 0.13)',
    '--ct-accent-contrast': '#ffffff',
    '--ct-teal': '#38a89d',
    '--ct-teal-soft': 'rgba(56, 168, 157, 0.12)',
    '--ct-green': '#4cc38a',
    '--ct-green-soft': 'rgba(76, 195, 138, 0.12)',
    '--ct-amber': '#e0a23b',
    '--ct-amber-soft': 'rgba(224, 162, 59, 0.13)',
    '--ct-red': '#e55353',
    '--ct-red-soft': 'rgba(229, 83, 83, 0.13)',
    '--ct-canvas-bg': '#131417',
    '--ct-canvas-grid': 'rgba(237, 237, 239, 0.07)',
    '--ct-canvas-wall': '#3a3d46',
    '--ct-code-bg': '#121316',
    '--ct-ease': 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  light: {
    '--ct-bg': '#f7f7f5',
    '--ct-surface': '#ffffff',
    '--ct-surface-2': '#f1f1ee',
    '--ct-surface-3': '#e7e7e2',
    '--ct-border': 'rgba(23, 23, 23, 0.09)',
    '--ct-border-strong': 'rgba(23, 23, 23, 0.16)',
    '--ct-text': '#171717',
    '--ct-text-2': '#52525b',
    '--ct-text-3': '#686872',
    '--ct-accent': '#2b59c3',
    '--ct-accent-hover': '#2349a3',
    '--ct-accent-ink': '#244cad',
    '--ct-accent-soft': 'rgba(43, 89, 195, 0.09)',
    '--ct-accent-contrast': '#ffffff',
    '--ct-teal': '#0f766e',
    '--ct-teal-soft': 'rgba(15, 118, 110, 0.09)',
    '--ct-green': '#15803d',
    '--ct-green-soft': 'rgba(21, 128, 61, 0.09)',
    '--ct-amber': '#b45309',
    '--ct-amber-soft': 'rgba(180, 83, 9, 0.1)',
    '--ct-red': '#c93434',
    '--ct-red-soft': 'rgba(201, 52, 52, 0.09)',
    '--ct-canvas-bg': '#fafaf8',
    '--ct-canvas-grid': 'rgba(23, 23, 23, 0.08)',
    '--ct-canvas-wall': '#3f434d',
    '--ct-code-bg': '#f8f8f6',
    '--ct-ease': 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
};

/**
 * 将指定主题的沙箱 CSS 变量表序列化为 `:root` 样式声明块。
 *
 * @param theme
 * @returns
 */
export function formatCssVarBlock(theme: ThemeMode): string {
  const vars = SANDBOX_THEME_VARS[theme];
  const entries = Object.entries(vars)
    .map(([key, value]) => `  ${key}: ${value};`)
    .join('\n');
  return `:root {\n${entries}\n  color-scheme: ${theme};\n}`;
}
