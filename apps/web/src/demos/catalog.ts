import type { DemoId } from '@warm-tutor/shared';

/** 免 Key 内置示例的轻量元数据（不包含交互课件 HTML 源码，可供公开页轻量引用） */
export interface DemoCatalogEntry {
  /** 演示主题唯一标识 */
  id: DemoId;
  /** 演示课件完整标题 */
  title: string;
  /** 顶栏切换胶囊使用的简短标签 */
  shortLabel: string;
  /** 所属计算机核心领域或跨学科分类 */
  category: string;
  /** 面向访客的学科主题标签 */
  subject: string;
  /** 课件教学目标与核心实验说明 */
  summary: string;
}

/** 内置六套免 Key 跨学科（计算机、金融、物理与天文）示例的元数据注册表 */
export const DEMO_CATALOG: Record<DemoId, DemoCatalogEntry> = {
  dijkstra: {
    id: 'dijkstra',
    title: 'Dijkstra / A* 寻路步进实验',
    shortLabel: 'Dijkstra / A*',
    category: '图论与最短路算法',
    subject: '计算机科学',
    summary: '对比无启发式 Dijkstra 与曼哈顿启发式 A* 的扩展前沿、优先队列排序与边松弛过程。',
  },
  raft: {
    id: 'raft',
    title: 'Raft 选主与网络分区模拟器',
    shortLabel: 'Raft 选主与脑裂',
    category: '分布式共识系统',
    subject: '计算机科学',
    summary: '手动击杀 Leader、制造网络分区并调节选举超时，直观观察 Term 与多数派投票流转。',
  },
  'event-loop': {
    id: 'event-loop',
    title: 'JS Event Loop 宏微任务调度台',
    shortLabel: 'JS Event Loop',
    category: 'JavaScript 运行时底层',
    subject: '计算机科学',
    summary: '单步推演 Call Stack、Microtask Queue 与 Macrotask Queue，并预测异步输出顺序。',
  },
  'compound-interest': {
    id: 'compound-interest',
    title: '复利增长与 72 法则动态图',
    shortLabel: '复利与 72 法则',
    category: '金融与经济学',
    subject: '金融与经济学',
    summary: '拖动年化利率、通胀率与投资年限，直观对比名义复利、扣除通胀的实际复利与单利基线。',
  },
  'harmonic-motion': {
    id: 'harmonic-motion',
    title: '简谐振动与阻尼衰减模拟',
    shortLabel: '阻尼与共振',
    category: '自然科学与物理',
    subject: '物理',
    summary: '实时调节弹簧刚度 k、质量 m 与阻尼系数 c，对比欠阻尼振荡、临界阻尼与过阻尼衰减曲线。',
  },
  'earth-orbit': {
    id: 'earth-orbit',
    title: '地球自转、公转与四季成因',
    shortLabel: '地球公转与四季',
    category: '天文与地球科学',
    subject: '天文',
    summary:
      '在 3D 太阳-地球系统中调节地轴倾角、公转日期与时间流速，观察太阳直射点、昼夜半球与二分二至的变化。',
  },
};

/** 按展示顺序排列的内置跨学科示例元数据列表 */
export const DEMO_CATALOG_LIST: DemoCatalogEntry[] = [
  DEMO_CATALOG.dijkstra,
  DEMO_CATALOG.raft,
  DEMO_CATALOG['event-loop'],
  DEMO_CATALOG['compound-interest'],
  DEMO_CATALOG['harmonic-motion'],
  DEMO_CATALOG['earth-orbit'],
];
