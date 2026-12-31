import { useLayoutStore } from '../layout-store';
import { buildInitialMessages } from '../workbench-messages';
import type { ChatActions, ChatState, WorkbenchSliceCreator } from './types';
import { resolveUpdater } from './updater';

/** 对话切片的状态与动作组合 */
export type ChatSlice = ChatState & ChatActions;

/**
 * 创建对话切片：持有消息流、流式状态、累计 Token 与未读提示。
 * @returns
 */
export const createChatSlice: WorkbenchSliceCreator<ChatSlice> = (set) => ({
  messages: buildInitialMessages('dijkstra'),
  isStreaming: false,
  totalTokens: 0,
  hasUnreadChat: false,
  setMessages: (next) =>
    set((state) => ({
      messages: resolveUpdater(state.messages, next),
    })),
  setIsStreaming: (streaming) => set({ isStreaming: streaming }),
  setTotalTokens: (next) =>
    set((state) => ({
      totalTokens: resolveUpdater(state.totalTokens, next),
    })),
  setHasUnreadChat: (unread) => set({ hasUnreadChat: unread }),
  toggleChatPanel: () => {
    const layout = useLayoutStore.getState();
    const willOpen = !layout.chatOpen;
    layout.toggleChatPanel();
    if (willOpen) {
      set({ hasUnreadChat: false });
    }
  },
});
