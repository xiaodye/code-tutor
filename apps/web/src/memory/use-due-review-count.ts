import { useEffect, useState } from 'react';
import { PREBUILT_DEMO_MEMORY_GRAPH } from './demo-seed';
import { countDueReviewConcepts, subscribeMemoryGraphChanged } from './useMemoryGraph';

/**
 * 读取并实时同步左侧全局「记忆图谱」入口的到期复习角标数量。
 * 首次挂载时拉取一次图谱响应，并订阅图谱模块的变更事件；离线模式保留预置种子角标。
 * @returns 当前到期或薄弱待复习的概念数量
 */
export function useDueReviewCount(): number {
  const [dueReviewCount, setDueReviewCount] = useState<number>(() =>
    countDueReviewConcepts(PREBUILT_DEMO_MEMORY_GRAPH.nodes),
  );

  useEffect(() => {
    let active = true;
    void fetch('/api/memory/graph', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: unknown) => {
        if (!active || !json || typeof json !== 'object') return;
        const nodes = (json as { nodes?: unknown }).nodes;
        if (Array.isArray(nodes)) {
          setDueReviewCount(
            countDueReviewConcepts(nodes as typeof PREBUILT_DEMO_MEMORY_GRAPH.nodes),
          );
        }
      })
      .catch(() => {
        // 离线免 Key 模式保留预置种子角标
      });
    const unsubscribe = subscribeMemoryGraphChanged((nodes) => {
      setDueReviewCount(countDueReviewConcepts(nodes));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return dueReviewCount;
}
