import type { DemoId, MilestoneKind } from '@code-tutor/shared';
import { COMPOUND_INTEREST_LAB_HTML } from './compound-interest-lab';
import { DIJKSTRA_LAB_HTML } from './dijkstra-lab';
import { EVENT_LOOP_LAB_HTML } from './event-loop-lab';
import { HARMONIC_MOTION_LAB_HTML } from './harmonic-motion-lab';
import { RAFT_LAB_HTML } from './raft-lab';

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

/** 内置五套免 Key 跨学科（计算机、金融与物理）精品交互 Demo 注册表 */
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
        '我们把问题拆小：请看右下角「边松弛日志」里最新弹出的节点 u，比较它当前 g(u)+1 与邻居原距离 g(v)。在 Dijkstra 里优先队列按 g(n) 从小到大弹出，而 A* 按 f(n)=g(n)+h(n) 排序——试着给终点前方加一堵墙，再单步走 3 步观察队列顶部元素的变化。',
      lab_complete:
        '你已经走完了一轮最短路搜索。试着保持同样的障碍物布局，在 Dijkstra 和 A* 之间切换各跑一次，对比两者探索的节点总数，并思考：如果边权出现负数，为什么刚才依赖的「出队即最优」假设会失效？',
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
      '在 5 节点 Raft 集群中，试着先点击「制造脑裂分区 (2 vs 3)」，观察旧 Leader S1 所在的少数派和右侧多数派 [S3, S4, S5] 各自会发生什么。为什么系统不会同时提交冲突日志？',
    milestoneReplies: {
      stuck:
        '抓住一个核心不变量：**任意两个多数派（Quorum = ⌈5/2⌉ = 3）必然至少共享 1 个交集节点**。当 S1 被隔绝在 2 节点分区里，它凑不够 3 个 ACK 来提交新日志；而右侧 3 节点能推举出更高 Term 的新主。网络恢复后，旧主一旦看到更高 Term 就会立刻降级为 Follower。',
      checkpoint:
        '新一轮多数派选主已完成，注意新 Leader 的 Term 编号严格大于旧任期。试着点击「恢复网络分区」，看看旧 Leader 收到更高任期的心跳后会发生什么状态转换。',
    },
    html: RAFT_LAB_HTML,
  },
  'event-loop': {
    id: 'event-loop',
    title: 'JS Event Loop 宏微任务调度台',
    shortLabel: 'JS Event Loop',
    category: 'JavaScript 运行时底层',
    summary: '单步推演 Call Stack、Microtask Queue 与 Macrotask Queue，并预测异步输出顺序。',
    initialTutorPrompt:
      '先别急着点「单步推演」：读一遍左侧的异步代码，试着在右下角预测输出顺序。如果拿不准，重点盯住两件事——同步调用栈何时清空，以及微任务队列是不是总在下一个宏任务之前彻底排空？',
    milestoneReplies: {
      repeated_mistake:
        '这里正是 JS 运行时最容易踩坑的地方。请按这三步再单步走一遍：① 先跑完所有同步代码（含 `new Promise` 构造器和 `await` 之前的部分）；② 调用栈一清空，**彻底排空 Microtask Queue**（包括执行微任务时新追加的微任务）；③ 最后才从 Macrotask Queue 取一个宏任务开启下一轮 Tick。',
      stuck:
        '把 Event Loop 想成两级调度：同步代码在调用栈内顺序执行，Microtask 队列在调用栈清空后必须全部排空，Macrotask 队列每次 Tick 仅取出 1 个任务执行。试着点 3 次「单步推演」观察任务进入不同队列的时机。',
      lab_complete:
        '预测准确，你已经掌握了这个样例的调度顺序。试着切换到下一难度的异步代码样例（尤其是「嵌套微任务」与「async/await 切分」），验证你的心智模型是否依然成立。',
    },
    html: EVENT_LOOP_LAB_HTML,
  },
  'compound-interest': {
    id: 'compound-interest',
    title: '复利增长与 72 法则动态图',
    shortLabel: '复利与 72 法则',
    category: '金融与经济学',
    summary: '拖动年化利率、通胀率与投资年限，直观对比名义复利、扣除通胀的实际复利与单利基线。',
    initialTutorPrompt:
      '先阅读右侧活教材第一、二节，再进入交互式课件拖动「通胀率」滑块到 4%：你觉得看似可观的 8% 名义收益，在扣除通胀后 20 年的购买力还剩多少？',
    milestoneReplies: {
      stuck:
        '抓住费雪方程式的近似关系：**实际利率 ≈ 名义利率 − 通胀率**。试着把通胀率滑块从 0% 慢慢拖到 6%，观察虚线「实际复利」和实线「名义复利」之间的剪刀差是如何随时间放大的。',
    },
    html: COMPOUND_INTEREST_LAB_HTML,
  },
  'harmonic-motion': {
    id: 'harmonic-motion',
    title: '简谐振动与阻尼衰减模拟',
    shortLabel: '阻尼与共振',
    category: '自然科学与物理',
    summary: '实时调节弹簧刚度 k、质量 m 与阻尼系数 c，对比欠阻尼振荡、临界阻尼与过阻尼衰减曲线。',
    initialTutorPrompt:
      '试着点击实验中的「一键切换临界阻尼 (ζ=1)」，对比它和 ζ=0.2、ζ=1.8 回到平衡位置的速度差异。为什么汽车减震器最接近临界阻尼？',
    milestoneReplies: {
      stuck:
        '核心判据是**阻尼比 ζ = c / (2√km)**：当 ζ < 1 时系统会来回振荡并沿指数包络线衰减；当 ζ = 1 时恰能以最快速度无过冲回到平衡；当 ζ > 1 时阻力过大导致缓慢爬行归位。',
    },
    html: HARMONIC_MOTION_LAB_HTML,
  },
};

/** 按展示顺序排列的内置跨学科 Demo 列表 */
export const DEMO_LIST: DemoDefinition[] = [
  DEMO_REGISTRY.dijkstra,
  DEMO_REGISTRY.raft,
  DEMO_REGISTRY['event-loop'],
  DEMO_REGISTRY['compound-interest'],
  DEMO_REGISTRY['harmonic-motion'],
];

/**
 * 根据 Demo ID 获取对应的演示课件定义。
 */
export function getDemoDefinition(id: DemoId): DemoDefinition {
  return DEMO_REGISTRY[id];
}
