import type { ThemeMode } from '@code-tutor/shared';

export const SANDBOX_THEME_VARS: Record<ThemeMode, Record<string, string>> = {
  dark: {
    '--ct-bg': '#0c0d10',
    '--ct-surface': '#13151a',
    '--ct-surface-2': '#1a1d24',
    '--ct-surface-3': '#222631',
    '--ct-border': '#272b36',
    '--ct-border-strong': '#363c4c',
    '--ct-text': '#eef0f4',
    '--ct-text-2': '#9ca3b4',
    '--ct-text-3': '#6c7385',
    '--ct-accent': '#3b82f6',
    '--ct-accent-soft': 'rgba(59, 130, 246, 0.14)',
    '--ct-teal': '#14b8a6',
    '--ct-teal-soft': 'rgba(20, 184, 166, 0.14)',
    '--ct-green': '#22c55e',
    '--ct-green-soft': 'rgba(34, 197, 94, 0.14)',
    '--ct-amber': '#f59e0b',
    '--ct-amber-soft': 'rgba(245, 158, 11, 0.15)',
    '--ct-red': '#ef4444',
    '--ct-red-soft': 'rgba(239, 68, 68, 0.15)',
    '--ct-canvas-bg': '#0f1116',
    '--ct-canvas-grid': '#1e2330',
    '--ct-canvas-wall': '#3a4154',
    '--ct-code-bg': '#0e1015',
  },
  light: {
    '--ct-bg': '#f6f7f9',
    '--ct-surface': '#ffffff',
    '--ct-surface-2': '#f1f3f6',
    '--ct-surface-3': '#e7ebf0',
    '--ct-border': '#e2e6ee',
    '--ct-border-strong': '#cbd2df',
    '--ct-text': '#14171f',
    '--ct-text-2': '#525b6e',
    '--ct-text-3': '#7f889b',
    '--ct-accent': '#2563eb',
    '--ct-accent-soft': 'rgba(37, 99, 235, 0.1)',
    '--ct-teal': '#0d9488',
    '--ct-teal-soft': 'rgba(13, 148, 136, 0.11)',
    '--ct-green': '#16a34a',
    '--ct-green-soft': 'rgba(22, 163, 74, 0.11)',
    '--ct-amber': '#d97706',
    '--ct-amber-soft': 'rgba(217, 119, 6, 0.12)',
    '--ct-red': '#dc2626',
    '--ct-red-soft': 'rgba(220, 38, 38, 0.11)',
    '--ct-canvas-bg': '#fbfcfe',
    '--ct-canvas-grid': '#e5e9f0',
    '--ct-canvas-wall': '#334155',
    '--ct-code-bg': '#f8fafc',
  },
};

export function formatCssVarBlock(theme: ThemeMode): string {
  const vars = SANDBOX_THEME_VARS[theme];
  const entries = Object.entries(vars)
    .map(([key, value]) => `  ${key}: ${value};`)
    .join('\n');
  return `:root {\n${entries}\n  color-scheme: ${theme};\n}`;
}
