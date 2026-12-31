import type { DemoId, MilestoneKind } from '@warm-tutor/shared';
import { DEMO_CATALOG, DEMO_CATALOG_LIST, type DemoCatalogEntry } from './catalog';
import { COMPOUND_INTEREST_LAB_HTML } from './compound-interest-lab';
import { DIJKSTRA_LAB_HTML } from './dijkstra-lab';
import { EARTH_ORBIT_LAB_HTML } from './earth-orbit-lab';
import { EVENT_LOOP_LAB_HTML } from './event-loop-lab';
import { HARMONIC_MOTION_LAB_HTML } from './harmonic-motion-lab';
import { RAFT_LAB_HTML } from './raft-lab';

/** 免 Key 演示模式中的单个交互课件元数据与自包含源码定义 */
export interface DemoDefinition extends DemoCatalogEntry {
  /** 切换到该 Demo 时左侧对话流展示的苏格拉底式开场引导 */
  initialTutorPrompt: string;
  /** 按里程碑类型定制的免 Key 本地引导回复模板 */
  milestoneReplies: Partial<Record<MilestoneKind, string>>;
  /** 自包含单文件交互课件 HTML 源码 */
  html: string;
}

/** 内置六套免 Key 跨学科（计算机、金融、物理与天文）精品交互 Demo 注册表 */
export const DEMO_REGISTRY: Record<DemoId, DemoDefinition> = {
  dijkstra: {
    ...DEMO_CATALOG.dijkstra,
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
    ...DEMO_CATALOG.raft,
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
    ...DEMO_CATALOG['event-loop'],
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
    ...DEMO_CATALOG['compound-interest'],
    initialTutorPrompt:
      '先阅读右侧活教材第一、二节，再进入交互式课件拖动「通胀率」滑块到 4%：你觉得看似可观的 8% 名义收益，在扣除通胀后 20 年的购买力还剩多少？',
    milestoneReplies: {
      stuck:
        '抓住费雪方程式的近似关系：**实际利率 ≈ 名义利率 − 通胀率**。试着把通胀率滑块从 0% 慢慢拖到 6%，观察虚线「实际复利」和实线「名义复利」之间的剪刀差是如何随时间放大的。',
    },
    html: COMPOUND_INTEREST_LAB_HTML,
  },
  'harmonic-motion': {
    ...DEMO_CATALOG['harmonic-motion'],
    initialTutorPrompt:
      '试着点击实验中的「一键切换临界阻尼 (ζ=1)」，对比它和 ζ=0.2、ζ=1.8 回到平衡位置的速度差异。为什么汽车减震器最接近临界阻尼？',
    milestoneReplies: {
      stuck:
        '核心判据是**阻尼比 ζ = c / (2√km)**：当 ζ < 1 时系统会来回振荡并沿指数包络线衰减；当 ζ = 1 时恰能以最快速度无过冲回到平衡；当 ζ > 1 时阻力过大导致缓慢爬行归位。',
    },
    html: HARMONIC_MOTION_LAB_HTML,
  },
  'earth-orbit': {
    ...DEMO_CATALOG['earth-orbit'],
    initialTutorPrompt:
      '先别急着背「地球公转一圈是一年」：把右侧切到 3D 实验，暂停公转后把地轴倾角拖到 0°，再对比 23.44° 与 45° 时北回归线正午太阳高度和昼夜长短有什么不同。你觉得四季的冷热主要取决于日地距离，还是太阳直射角度？',
    milestoneReplies: {
      stuck:
        '把问题拆成两条独立的线：① 地球自转 → 昼夜交替与晨昏线；② 地轴倾斜 23.44° + 公转 → 太阳直射点在南北回归线之间往返。先在实验里把倾角改成 0°，观察太阳直射点是否还会移动；再恢复 23.44° 对比夏至与冬至的北回归线正午太阳高度。',
      checkpoint:
        '你已经完成了一次倾角对比实验。请用两句话总结：当地轴倾角从 0° 变为 23.44° 时，太阳直射点的纬度范围如何变化？为什么北半球夏至时太阳直射北回归线、而南半球却处于冬季？',
      lab_complete:
        '你已经走完一圈公转。试着比较 1 月初与 7 月初的日地距离与北半球季节：地球在 1 月初反而离太阳更近，但北半球仍是冬季——这说明四季由太阳直射角度与昼长决定，而不是由日地距离远近直接决定。',
      repeated_mistake:
        '这里最容易把「日地距离」和「太阳高度角」混为一谈。请回到实验里保持倾角 23.44° 不变，只拖动公转日期滑块：日地距离变化很小，但北回归线的正午太阳高度和北纬 40° 的昼长却发生了明显变化。',
    },
    html: EARTH_ORBIT_LAB_HTML,
  },
};

/** 按展示顺序排列的内置跨学科 Demo 列表 */
export const DEMO_LIST: DemoDefinition[] = DEMO_CATALOG_LIST.map(
  (entry) => DEMO_REGISTRY[entry.id],
);

/**
 * 根据 Demo ID 获取对应的演示课件定义。
 * @param id
 * @returns
 */
export function getDemoDefinition(id: DemoId): DemoDefinition {
  return DEMO_REGISTRY[id];
}
