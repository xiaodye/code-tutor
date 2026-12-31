import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { clampChatWidthRatio } from './layout-storage';

/** useSplitResizer Hook 的配置选项 */
export interface UseSplitResizerOptions {
  /** 是否启用桌面端双栏拖拽（窄屏或单面板展开时为 false） */
  enabled: boolean;
  /** 当前已持久化的对话区宽度比例 */
  ratio: number;
  /** 拖拽结束提交最终比例时的持久化回调 */
  onCommitRatio: (ratio: number) => void;
  /** 双击分隔线复位默认 40/60 比例的回调 */
  onResetRatio: () => void;
}

/** useSplitResizer Hook 返回的容器绑定、夹紧比例与指针事件处理器 */
export interface UseSplitResizerResult {
  /** 需绑定到双栏容器元素的 ref，用于实时测量像素宽度 */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** 经容器真实像素宽度与硬边界夹紧后的对话区宽度比例 */
  clampedChatRatio: number;
  /** 是否正处于分隔线拖拽中（用于禁用文本选中与屏蔽 iframe 指针事件） */
  isDragging: boolean;
  /** 需透传到垂直分隔线元素上的 Pointer 与双击事件处理器 */
  resizerHandlers: {
    /** 指针按下开始捕获并进入拖拽态 */
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
    /** 指针移动实时更新夹紧后的临时分屏比例 */
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
    /** 指针抬起结束拖拽并持久化最终比例 */
    onPointerUp: () => void;
    /** 指针取消时安全清理拖拽态 */
    onPointerCancel: () => void;
    /** 失去指针捕获时安全清理拖拽态 */
    onLostPointerCapture: () => void;
    /** 双击分隔线复位默认 40/60 比例 */
    onDoubleClick: () => void;
  };
}

/**
 * 管理桌面端对话栏与学习舞台之间的可拖拽垂直分隔线状态机：
 * 追踪容器宽度、执行 300px/360px 最小宽度硬边界夹紧、通过 Pointer Capture 防止跨 iframe 断触，并在松手时持久化比例。
 * @param options
 * @returns
 */
export function useSplitResizer({
  enabled,
  ratio,
  onCommitRatio,
  onResetRatio,
}: UseSplitResizerOptions): UseSplitResizerResult {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const dragRatioRef = useRef<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    setContainerWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const computeClampedFromPointer = (clientX: number): number | null => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return null;
    return clampChatWidthRatio((clientX - rect.left) / rect.width, rect.width);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !enabled) return;
    const next = computeClampedFromPointer(event.clientX);
    if (next === null) return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    dragRatioRef.current = next;
    setDragRatio(next);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const next = computeClampedFromPointer(event.clientX);
    if (next === null) return;
    dragRatioRef.current = next;
    setDragRatio(next);
  };

  const finishDrag = () => {
    if (!isDragging) return;
    const finalRatio = dragRatioRef.current;
    setIsDragging(false);
    setDragRatio(null);
    dragRatioRef.current = null;
    if (finalRatio !== null) {
      onCommitRatio(finalRatio);
    }
  };

  const onDoubleClick = () => {
    setIsDragging(false);
    setDragRatio(null);
    dragRatioRef.current = null;
    onResetRatio();
  };

  const clampedChatRatio = clampChatWidthRatio(dragRatio ?? ratio, containerWidth);

  return {
    containerRef,
    clampedChatRatio,
    isDragging,
    resizerHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishDrag,
      onPointerCancel: finishDrag,
      onLostPointerCapture: finishDrag,
      onDoubleClick,
    },
  };
}
