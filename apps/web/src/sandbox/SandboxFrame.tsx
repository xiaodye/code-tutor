import {
  TUTOR_BRIDGE_PROTOCOL,
  TUTOR_BRIDGE_VERSION,
  parseSandboxMessage,
  type HostThemeChangeMessage,
  type SandboxEmitMilestoneMessage,
  type SandboxRuntimeErrorMessage,
  type SandboxSyncStateMessage,
  type ThemeMode,
} from '@code-tutor/shared';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { buildSandboxSrcDoc } from './build-srcdoc';
import { SANDBOX_THEME_VARS } from './theme-tokens';

export interface SandboxFrameProps {
  html: string;
  title: string;
  theme: ThemeMode;
  syncDebounceMs?: number;
  onReady?: () => void;
  onSyncState?: (message: SandboxSyncStateMessage) => void;
  onMilestone?: (message: SandboxEmitMilestoneMessage) => void;
  onRuntimeError?: (message: SandboxRuntimeErrorMessage) => void;
}

const noopSubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

export function SandboxFrame({
  html,
  title,
  theme,
  syncDebounceMs = 250,
  onReady,
  onSyncState,
  onMilestone,
  onRuntimeError,
}: SandboxFrameProps) {
  const isClient = useIsClient();
  const reactId = useId();
  const [initialTheme] = useState<ThemeMode>(theme);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const currentThemeRef = useRef<ThemeMode>(theme);
  const latestCallbacksRef = useRef({ onReady, onSyncState, onMilestone, onRuntimeError });
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSyncRef = useRef<SandboxSyncStateMessage | null>(null);

  useEffect(() => {
    latestCallbacksRef.current = { onReady, onSyncState, onMilestone, onRuntimeError };
  }, [onReady, onSyncState, onMilestone, onRuntimeError]);

  const channelToken = useMemo(() => {
    const clean = reactId.replace(/[^a-zA-Z0-9]/g, '');
    return `ct-sandbox-${clean}-v1`;
  }, [reactId]);

  // Only rebuild srcDoc when the lab HTML changes (never reload iframe on theme toggle)
  const srcDoc = useMemo(() => {
    if (!isClient) return '';
    return buildSandboxSrcDoc({
      html,
      theme: initialTheme,
      channelToken,
      assetBaseUrl: window.location.origin,
    });
  }, [html, isClient, channelToken, initialTheme]);

  // Sync theme changes live into the sandbox without reloading iframe state
  useEffect(() => {
    if (!isClient) return;
    currentThemeRef.current = theme;
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;

    const msg: HostThemeChangeMessage = {
      protocol: TUTOR_BRIDGE_PROTOCOL,
      version: TUTOR_BRIDGE_VERSION,
      channelToken,
      type: 'theme_change',
      theme,
      cssVars: SANDBOX_THEME_VARS[theme],
    };
    targetWindow.postMessage(msg, '*');
  }, [theme, isClient, channelToken]);

  // Listen to strict validated postMessage events from this exact iframe only
  useEffect(() => {
    if (!isClient) return;

    const handleMessage = (event: MessageEvent) => {
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) return;

      const parsed = parseSandboxMessage(event.data, channelToken);
      if (!parsed) return;

      switch (parsed.type) {
        case 'bridge_ready': {
          const activeTheme = currentThemeRef.current;
          const syncThemeMsg: HostThemeChangeMessage = {
            protocol: TUTOR_BRIDGE_PROTOCOL,
            version: TUTOR_BRIDGE_VERSION,
            channelToken,
            type: 'theme_change',
            theme: activeTheme,
            cssVars: SANDBOX_THEME_VARS[activeTheme],
          };
          iframeWindow.postMessage(syncThemeMsg, '*');
          latestCallbacksRef.current.onReady?.();
          break;
        }
        case 'sync_state': {
          pendingSyncRef.current = parsed;
          if (debounceTimerRef.current !== null) {
            clearTimeout(debounceTimerRef.current);
          }
          debounceTimerRef.current = setTimeout(() => {
            const latest = pendingSyncRef.current;
            pendingSyncRef.current = null;
            debounceTimerRef.current = null;
            if (latest) {
              latestCallbacksRef.current.onSyncState?.(latest);
            }
          }, syncDebounceMs);
          break;
        }
        case 'emit_milestone': {
          latestCallbacksRef.current.onMilestone?.(parsed);
          break;
        }
        case 'runtime_error': {
          latestCallbacksRef.current.onRuntimeError?.(parsed);
          break;
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [isClient, channelToken, syncDebounceMs]);

  if (!isClient) {
    return (
      <div
        data-testid="sandbox-ssr-placeholder"
        className="flex h-full w-full items-center justify-center rounded-xl border border-[var(--ct-border)] bg-[var(--ct-canvas-bg)] text-xs text-[var(--ct-text-3)]"
      >
        正在初始化安全交互沙箱...
      </div>
    );
  }

  return (
    <iframe
      ref={iframeRef}
      title={title}
      data-testid="sandbox-iframe"
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      className="h-full w-full rounded-xl border border-[var(--ct-border)] bg-[var(--ct-canvas-bg)]"
    />
  );
}
