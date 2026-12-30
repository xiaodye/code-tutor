import type { DemoId, MilestoneKind } from '@code-tutor/shared';
import { DIJKSTRA_LAB_HTML } from './dijkstra-lab';

/** 免 Key 演示模式中的单个交互课件元数据与自包含源码定义 */
export interface DemoDefinition {
  /** 演示主题唯一标识 */
  id: DemoId;
  /** 演示课件完整标题 */
  title: string;
  /** 顶栏切换胶囊使用的简短标签 */
  shortLabel: string;
  /** 所属计算机核心领域分类 */
  category: string;
  /** 课件教学目标与核心实验说明 */
  summary: string;
  /** 切换到该 Demo 时左侧对话流展示的苏格拉底式开场引导 */
  initialTutorPrompt: string;
  /** 按里程碑类型定制的免 Key 本地引导回复模板 */
  milestoneReplies: Partial<Record<MilestoneKind, string>>;
  /** 自包含单文件交互课件 HTML 源码 */
  html: string;
}

/**
 * 为尚未交付的后续切片演示生成主题自适应占位 HTML。
 */
function buildComingSoonHtml(title: string, description: string): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  body { display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
  .box { max-width:460px; background:var(--ct-surface); border:1px solid var(--ct-border); border-radius:12px; padding:20px; text-align:center; }
  h1 { margin:0 0 8px; font-size:16px; color:var(--ct-text); }
  p { margin:0; font-size:13px; color:var(--ct-text-2); line-height:1.6; }
</style>
</head>
<body>
  <div class="box">
    <h1>${title}</h1>
    <p>${description}</p>
  </div>
</body>
</html>`;
}

/** 内置三套免 Key 计算机硬核领域精品交互 Demo 注册表 */
export const DEMO_REGISTRY: Record<DemoId, DemoDefinition> = {
  dijkstra: {
    id: 'dijkstra',
    title: 'Dijkstra / A* 寻路步进实验',
    shortLabel: 'Dijkstra / A*',
    category: '图论与最短路算法',
    summary: '对比无启发式 Dijkstra 与曼哈顿启发式 A* 的扩展前沿、优先队列排序与边松弛过程。',
    initialTutorPrompt:
      '我们先不急着背公式：试着在右侧网格直接点击「单步推演」观察优先队列弹出顺序，再切换到 A* 对比探索节点数的差异。你觉得启发式估价 h(n) 为什么能显著缩小搜索范围？',
    milestoneReplies: {
      stuck:
        '别急，我们把问题拆小：请看右下角「边松弛日志」里最新弹出的节点 u，比较它当前 g(u)+1 与邻居原距离 g(v)。在 Dijkstra 里优先队列按 g(n) 从小到大弹出，而 A* 按 f(n)=g(n)+h(n) 排序——试着给终点前方加一堵墙，再单步走 3 步观察队列顶部元素的变化！',
      lab_complete:
        '漂亮！你已经走完了一轮最短路搜索。试着保持同样的障碍物布局，在 Dijkstra 和 A* 之间切换各跑一次，对比两者探索的节点总数，并思考：如果边权出现负数，为什么刚才依赖的「出队即最优」假设会失效？',
      checkpoint:
        '起点到终点被障碍物完全封死了，优先队列清空后算法终止。这说明在有限连通图中，Dijkstra/A* 不仅能找到最短路径，也能在所有可达节点都出队后给出「不可达」的完备判定。',
    },
    html: DIJKSTRA_LAB_HTML,
  },
  raft: {
    id: 'raft',
    title: 'Raft 选主与网络分区模拟器',
    shortLabel: 'Raft 选主与脑裂',
    category: '分布式共识系统',
    summary: '手动击杀 Leader、制造网络分区并调节选举超时，直观观察 Term 与多数派投票流转。',
    initialTutorPrompt:
      'Raft 选主模拟实验将在 Slice 04 交付；当前请先体验「Dijkstra / A* 寻路步进实验」。',
    milestoneReplies: {},
    html: buildComingSoonHtml(
      'Raft 选主与网络分区模拟器',
      '该精品交互实验将在下一工单（Slice 04）完整交付。',
    ),
  },
  'event-loop': {
    id: 'event-loop',
    title: 'JS Event Loop 宏微任务调度台',
    shortLabel: 'JS Event Loop',
    category: 'JavaScript 运行时底层',
    summary: '单步推演 Call Stack、Microtask Queue 与 Macrotask Queue，并预测异步输出顺序。',
    initialTutorPrompt:
      'JS Event Loop 调度台将在 Slice 04 交付；当前请先体验「Dijkstra / A* 寻路步进实验」。',
    milestoneReplies: {},
    html: buildComingSoonHtml(
      'JS Event Loop 宏微任务调度台',
      '该精品交互实验将在下一工单（Slice 04）完整交付。',
    ),
  },
};

/** 按展示顺序排列的内置 Demo 列表 */
export const DEMO_LIST: DemoDefinition[] = [
  DEMO_REGISTRY.dijkstra,
  DEMO_REGISTRY.raft,
  DEMO_REGISTRY['event-loop'],
];

/**
 * 根据 Demo ID 获取对应的演示课件定义。
 */
export function getDemoDefinition(id: DemoId): DemoDefinition {
  return DEMO_REGISTRY[id];
}
