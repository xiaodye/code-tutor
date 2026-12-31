import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist, type PersistStorage } from 'zustand/middleware';

/** 工作台面板显隐与分屏比例持久化状态 */
export interface PanelLayoutState {
  /** 桌面端最左侧固定菜单栏是否展开（false 时原地折叠为极窄图标条） */
  sidebarOpen: boolean;
  /** 苏格拉底私教对话面板是否展开 */
  chatOpen: boolean;
  /** 右侧动态学习舞台面板是否展开 */
  stageOpen: boolean;
  /** 双主面板同时展开时，对话区占主工作区容器宽度的比例（默认 0.4，即 40/60 分屏） */
  chatWidthRatio: number;
}

/** 本地持久化存储键 */
export const LAYOUT_STORAGE_KEY = 'codetutor.layoutState';

/** 默认对话栏与学习舞台宽度分配比例（40 / 60） */
export const DEFAULT_CHAT_WIDTH_RATIO = 0.4;

/** 桌面端双栏拖拽时对话区的最小像素宽度硬边界 */
export const MIN_CHAT_WIDTH_PX = 360;

/** 桌面端双栏拖拽时右侧学习舞台的最小像素宽度硬边界 */
export const MIN_STAGE_WIDTH_PX = 360;

/** 持久化层允许保存的宽屏安全比例下限（避免超宽屏 360px 下限在松手时被回弹裁切） */
const STORED_MIN_RATIO = 0.05;

/** 持久化层允许保存的宽屏安全比例上限（避免超宽屏 360px 下限在松手时被回弹裁切） */
const STORED_MAX_RATIO = 0.95;

/** 容器宽度尚未测量时的保守默认夹紧区间 */
const FALLBACK_MIN_RATIO = 0.2;
const FALLBACK_MAX_RATIO = 0.8;

/** 桌面端默认三区布局状态（会话栏、对话区与学习舞台均展开，40/60 分屏） */
export const DEFAULT_PANEL_LAYOUT: PanelLayoutState = {
  sidebarOpen: true,
  chatOpen: true,
  stageOpen: true,
  chatWidthRatio: DEFAULT_CHAT_WIDTH_RATIO,
};

/** 桌面与窄屏抽屉切换的断点宽度（对应 Tailwind md: 768px） */
export const COMPACT_VIEWPORT_BREAKPOINT_PX = 768;

/**
 * 依据当前主工作区容器实际像素宽度，将对话区宽度比例夹紧在硬边界（对话 ≥ 360px、舞台 ≥ 360px）内；
 * 当容器过窄无法同时满足两个硬下限时，按最小宽度比例安全兜底以防横向溢出。
 * @param ratio 目标对话区宽度比例
 * @param containerWidthPx 主工作区容器实际像素宽度
 * @returns 夹紧后的合法对话区宽度比例
 */
export function clampChatWidthRatio(ratio: number, containerWidthPx: number): number {
  const safeRatio = Number.isFinite(ratio) ? ratio : DEFAULT_CHAT_WIDTH_RATIO;
  if (!Number.isFinite(containerWidthPx) || containerWidthPx <= 0) {
    return Math.min(Math.max(safeRatio, FALLBACK_MIN_RATIO), FALLBACK_MAX_RATIO);
  }

  const combinedMinPx = MIN_CHAT_WIDTH_PX + MIN_STAGE_WIDTH_PX;
  if (containerWidthPx <= combinedMinPx) {
    return MIN_CHAT_WIDTH_PX / combinedMinPx;
  }

  const minRatio = MIN_CHAT_WIDTH_PX / containerWidthPx;
  const maxRatio = (containerWidthPx - MIN_STAGE_WIDTH_PX) / containerWidthPx;
  return Math.min(Math.max(safeRatio, minRatio), maxRatio);
}

/**
 * 校验并纠正工作台面板布局状态，向后兼容旧版缺失 chatWidthRatio 的数据，
 * 并强制满足「对话区与学习舞台至少保留一个展开」不变量。
 * @param raw 原始或部分面板布局状态
 * @param compact 当前是否为窄屏视口（小于 md 断点，仅在缺少 sidebarOpen 时生效）
 * @returns 合法的完整面板布局状态
 */
export function sanitizePanelLayout(
  raw: Partial<PanelLayoutState> | null | undefined,
  compact = false,
): PanelLayoutState {
  const sidebarOpen = typeof raw?.sidebarOpen === 'boolean' ? raw.sidebarOpen : !compact;
  let chatOpen = typeof raw?.chatOpen === 'boolean' ? raw.chatOpen : true;
  let stageOpen = typeof raw?.stageOpen === 'boolean' ? raw.stageOpen : true;

  // 防呆不变量：禁止对话区与学习舞台同时收起导致主内容区空白
  if (!chatOpen && !stageOpen) {
    chatOpen = true;
    stageOpen = true;
  }

  const rawRatio =
    typeof raw?.chatWidthRatio === 'number' && Number.isFinite(raw.chatWidthRatio)
      ? raw.chatWidthRatio
      : DEFAULT_CHAT_WIDTH_RATIO;
  const chatWidthRatio = Math.min(Math.max(rawRatio, STORED_MIN_RATIO), STORED_MAX_RATIO);

  return { sidebarOpen, chatOpen, stageOpen, chatWidthRatio };
}

/**
 * 判断当前浏览器视口是否小于 md 断点（窄屏模式下隐藏 52px 图标条并禁用横向拖拽分屏）。
 * @returns 是否处于窄屏视口
 */
export function isCompactViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < COMPACT_VIEWPORT_BREAKPOINT_PX;
}

/**
 * 订阅视口跨越 768px 断点的媒体查询变化，用于响应式切换桌面双态栏与窄屏抽屉。
 * @param listener
 * @returns 取消订阅清理函数
 */
export function subscribeCompactViewport(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(`(max-width: ${COMPACT_VIEWPORT_BREAKPOINT_PX - 1}px)`);
  const onChange = () => listener();
  mql.addEventListener('change', onChange);
  return () => {
    mql.removeEventListener('change', onChange);
  };
}

/**
 * 读取当前浏览器是否处于窄屏视口，并在跨越断点时响应式更新（SSR 阶段固定为 false）。
 * @returns 是否处于窄屏视口
 */
export function useIsCompact(): boolean {
  return useSyncExternalStore<boolean>(subscribeCompactViewport, isCompactViewport, () => false);
}

/** 布局偏好 store 暴露的状态与同步动作 */
export interface LayoutStoreState extends PanelLayoutState {
  /** 切换侧栏展开态 */
  toggleSidebar: () => void;
  /** 直接设置侧栏展开态 */
  setSidebarOpen: (open: boolean) => void;
  /** 直接设置对话面板展开态（不得让对话与舞台同时收起） */
  setChatOpen: (open: boolean) => void;
  /** 直接设置学习舞台展开态（不得让对话与舞台同时收起） */
  setStageOpen: (open: boolean) => void;
  /** 切换对话面板展开态（对话与舞台不得同时收起） */
  toggleChatPanel: () => void;
  /** 切换学习舞台展开态（对话与舞台不得同时收起） */
  toggleStagePanel: () => void;
  /** 展开学习舞台（不改变对话面板状态） */
  openStagePanel: () => void;
  /** 更新对话区宽度比例（按持久化安全区间夹紧） */
  setChatWidthRatio: (ratio: number) => void;
  /** 恢复默认 40/60 分屏比例 */
  resetChatWidthRatio: () => void;
}

/**
 * 以现有原始 JSON 格式读写布局偏好，既保留存储键与数据结构，也接入 zustand persist 的版本迁移入口。
 * 读取时执行旧数据兼容与不变量修复；写入时同样先校验再落盘。
 */
const layoutStorage: PersistStorage<PanelLayoutState> = {
  getItem: (name) => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(name);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return {
        state: sanitizePanelLayout(parsed as Partial<PanelLayoutState>, false),
        version: 0,
      };
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(name, JSON.stringify(sanitizePanelLayout(value.state, false)));
    } catch {
      // 忽略隐私模式或受限环境的存储写入异常
    }
  },
  removeItem: (name) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // 忽略受限环境的存储删除异常
    }
  },
};

export const useLayoutStore = create<LayoutStoreState>()(
  persist(
    (set) => ({
      ...DEFAULT_PANEL_LAYOUT,
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
      setSidebarOpen: (open) =>
        set((state) => (state.sidebarOpen === open ? state : { sidebarOpen: open })),
      setChatOpen: (open) =>
        set((state) => {
          if (state.chatOpen === open) return state;
          if (!open && !state.stageOpen) return state;
          return { chatOpen: open };
        }),
      setStageOpen: (open) =>
        set((state) => {
          if (state.stageOpen === open) return state;
          if (!open && !state.chatOpen) return state;
          return { stageOpen: open };
        }),
      toggleChatPanel: () =>
        set((state) => {
          if (state.chatOpen && !state.stageOpen) return state;
          return { chatOpen: !state.chatOpen };
        }),
      toggleStagePanel: () =>
        set((state) => {
          if (state.stageOpen && !state.chatOpen) return state;
          return { stageOpen: !state.stageOpen };
        }),
      openStagePanel: () => set((state) => (state.stageOpen ? state : { stageOpen: true })),
      setChatWidthRatio: (ratio) =>
        set((state) => {
          const nextRatio = sanitizePanelLayout(
            { ...state, chatWidthRatio: ratio },
            false,
          ).chatWidthRatio;
          return nextRatio === state.chatWidthRatio ? state : { chatWidthRatio: nextRatio };
        }),
      resetChatWidthRatio: () =>
        set((state) =>
          state.chatWidthRatio === DEFAULT_CHAT_WIDTH_RATIO
            ? state
            : { chatWidthRatio: DEFAULT_CHAT_WIDTH_RATIO },
        ),
    }),
    {
      name: LAYOUT_STORAGE_KEY,
      version: 1,
      storage: layoutStorage,
      partialize: (state) => ({
        sidebarOpen: state.sidebarOpen,
        chatOpen: state.chatOpen,
        stageOpen: state.stageOpen,
        chatWidthRatio: state.chatWidthRatio,
      }),
      migrate: (persistedState) =>
        sanitizePanelLayout(persistedState as Partial<PanelLayoutState>, false),
      // 服务端不水合，客户端由 Provider 在挂载后显式水合，保证首个渲染与服务端一致
      skipHydration: true,
    },
  ),
);
