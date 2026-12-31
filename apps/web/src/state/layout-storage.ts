/** 工作台三区面板显隐状态 */
export interface PanelLayoutState {
  /** 最左侧统一会话侧边栏是否展开 */
  sidebarOpen: boolean;
  /** 苏格拉底私教对话面板是否展开 */
  chatOpen: boolean;
  /** 右侧动态学习舞台面板是否展开 */
  stageOpen: boolean;
}

/** 本地持久化存储键 */
export const LAYOUT_STORAGE_KEY = 'codetutor.layoutState';

/** 桌面端默认三区布局状态（会话栏、对话区与学习舞台均展开） */
export const DEFAULT_PANEL_LAYOUT: PanelLayoutState = {
  sidebarOpen: true,
  chatOpen: true,
  stageOpen: true,
};

/**
 * 校验并纠正工作台三区显隐状态，强制满足「至少保留一个主面板展开」不变量。
 * @param raw 原始或部分面板布局状态
 * @param isCompactViewport 当前是否为窄屏视口（小于 md 断点，仅在缺少 sidebarOpen 时生效）
 * @returns 合法的完整三区面板布局状态
 */
export function sanitizePanelLayout(
  raw: Partial<PanelLayoutState> | null | undefined,
  isCompactViewport = false,
): PanelLayoutState {
  const sidebarOpen =
    typeof raw?.sidebarOpen === 'boolean' ? raw.sidebarOpen : !isCompactViewport;
  let chatOpen = typeof raw?.chatOpen === 'boolean' ? raw.chatOpen : true;
  let stageOpen = typeof raw?.stageOpen === 'boolean' ? raw.stageOpen : true;

  // 防呆不变量：禁止对话区与学习舞台同时收起导致主内容区空白
  if (!chatOpen && !stageOpen) {
    chatOpen = true;
    stageOpen = true;
  }

  return { sidebarOpen, chatOpen, stageOpen };
}

/** 桌面与窄屏抽屉切换的断点宽度（对应 Tailwind md: 768px） */
export const COMPACT_VIEWPORT_BREAKPOINT_PX = 768;

/**
 * 判断当前浏览器视口是否小于 md 断点（窄屏模式下侧边栏以覆盖抽屉呈现）。
 * @returns 是否处于窄屏视口
 */
export function isCompactViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < COMPACT_VIEWPORT_BREAKPOINT_PX;
}

/**
 * 从 localStorage 读取持久化的三区面板显隐状态；无记录或解析失败时返回 null。
 * @returns 已保存的布局状态或 null
 */
export function readStoredPanelLayout(): PanelLayoutState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PanelLayoutState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return sanitizePanelLayout(parsed, isCompactViewport());
  } catch {
    return null;
  }
}

/**
 * 将三区面板显隐状态持久化写入 localStorage。
 * @param state 待持久化的合法面板布局状态
 */
export function writeStoredPanelLayout(state: PanelLayoutState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 忽略隐私模式或受限环境的存储写入异常
  }
}
