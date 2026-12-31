import type { DemoId, LessonDocument } from '@warm-tutor/shared';

/** 内置免 Key 示例对应的轻量活教材定义与交互实验锚定章节 */
export interface DemoLessonEntry {
  /** 结构化多章节活教材文档 */
  document: LessonDocument;
  /** 将交互实验入口卡锚定到活教材中的目标章节 ID */
  labSectionId: string;
}

const DEMO_UPDATED_AT = '2026-12-31T00:00:00.000Z';

/** 内置六套免 Key 跨学科（计算机、金融、物理与天文）演示课件的轻量活教材适配内容 */
export const DEMO_LESSONS: Record<DemoId, DemoLessonEntry> = {
  dijkstra: {
    labSectionId: 'relaxation',
    document: {
      id: 'demo-lesson-dijkstra',
      sessionId: 'dijkstra',
      title: 'Dijkstra 与 A* 启发式最短路',
      subtitle: '从无权图 BFS 到带权边松弛、优先队列贪心不变量与可采纳启发函数',
      discipline: '图论与算法',
      status: 'ready',
      updatedAt: DEMO_UPDATED_AT,
      sections: [
        {
          sectionId: 'intuition',
          title: '从无权 BFS 到带权最短路',
          level: 2,
          markdown: `在边权全部相等的网格中，普通 BFS 通过 FIFO 队列按跳数逐层向外扩展；但一旦路径出现不同代价或需要朝目标方向剪枝，就必须依据累计路径代价 $g(n)$ 与目标估价 $h(n)$ 重新排序搜索前沿 [1]。

$$
f(n) = g(n) + h(n)
$$

| 算法 | 优先队列键值 | 启发函数 $h(n)$ | 典型搜索前沿形态 |
| :--- | :--- | :--- | :--- |
| BFS | 跳数（FIFO） | 无 | 同心波纹逐层扩散 |
| Dijkstra | $g(n)$ | $h(n) = 0$ | 向四周均匀扩张的等值圆 |
| A* | $g(n) + h(n)$ | 曼哈顿 / 欧氏距离 | 沿目标方向收束的椭圆形前沿 |`,
        },
        {
          sectionId: 'relaxation',
          title: '边松弛不变量与交互推演',
          level: 2,
          markdown: `Dijkstra 算法的核心操作是**边松弛（Edge Relaxation）**：每当从最小堆中弹出当前 $g(u)$ 最小的节点 $u$ 时，依次检查其邻居 $v$ 是否能通过 $u$ 获得更短的路径 [1]：

\`\`\`ts
function relaxEdge(u: NodeId, v: NodeId, weight: number, dist: Map<NodeId, number>): boolean {
  const candidate = (dist.get(u) ?? Infinity) + weight;
  if (candidate < (dist.get(v) ?? Infinity)) {
    dist.set(v, candidate);
    return true; // 发现更优路径，触发优先队列更新
  }
  return false;
}
\`\`\`

> 关键易错点：节点**第一次入队**时的 $g(v)$ 并非最终最短距离，只有当节点在非负权图中从最小堆**出队**时，它的最短距离才真正锁定。请在下方进入交互式课件，单步观察优先队列与边松弛日志的实时变化。`,
        },
        {
          sectionId: 'heuristic',
          title: 'A* 可采纳性与负权边边界',
          level: 2,
          markdown: `若启发函数满足**可采纳性（Admissibility）**，即对所有节点都有 $0 \\le h(n) \\le h^*(n)$（永不高估真实剩余距离），A* 就能在大幅减少扩展节点数的同时保证找到全局最优解 [2]。

\`\`\`mermaid
flowchart LR
  Pop["弹出最小 f(n) 节点 u"] --> Goal{"u == 终点?"}
  Goal -- 是 --> Done["重建最短路径"]
  Goal -- 否 --> Relax["遍历邻居 v 执行边松弛"]
  Relax --> Better{"g(u)+w < g(v)?"}
  Better -- 是 --> Push["更新 g(v) 并压入 Open Set"]
  Better -- 否 --> Skip["保持原路径"]
  Push --> Pop
  Skip --> Pop
\`\`\`

当图中存在**负权边**时，已出队节点的距离可能被后续更远的负权路径反超，此时贪心选择性质失效，需要改用 Bellman-Ford 或 SPFA 算法 [1]。`,
        },
      ],
      citations: [
        {
          index: 1,
          title: 'Introduction to Algorithms (CLRS) — Single-Source Shortest Paths',
          url: 'https://mitpress.mit.edu/9780262046305/',
          domain: 'mitpress.mit.edu',
          snippet: 'Dijkstra 算法在非负权有向图上的边松弛不变量与贪心正确性证明。',
        },
        {
          index: 2,
          title: 'Red Blob Games — Introduction to the A* Algorithm',
          url: 'https://www.redblobgames.com/pathfinding/a-star/introduction.html',
          domain: 'www.redblobgames.com',
          snippet: '结合交互式网格直观拆解 Dijkstra 与 A* 启发式搜索前沿的差异。',
        },
      ],
    },
  },
  raft: {
    labSectionId: 'quorum',
    document: {
      id: 'demo-lesson-raft',
      sessionId: 'raft',
      title: 'Raft 分布式共识：选主、任期与多数派安全',
      subtitle: '拆解逻辑时钟 Term、随机选举超时与网络分区下的脑裂防护不变量',
      discipline: '分布式系统',
      status: 'ready',
      updatedAt: DEMO_UPDATED_AT,
      sections: [
        {
          sectionId: 'roles',
          title: '节点状态机与单调递增任期',
          level: 2,
          markdown: `Raft 将分布式共识拆解为**领导者选举**与**日志复制**两个相对独立的子问题 [1]。集群中每个节点在任意时刻都处于 Follower、Candidate 或 Leader 三种角色之一，并通过单调递增的逻辑任期号（Term）识别过期消息。

\`\`\`mermaid
stateDiagram-v2
  [*] --> Follower
  Follower --> Candidate: 选举超时未收到心跳
  Candidate --> Leader: 获得多数派选票
  Candidate --> Follower: 发现更高 Term 或新主
  Leader --> Follower: 收到更高 Term 响应
\`\`\``,
        },
        {
          sectionId: 'quorum',
          title: '多数派交集不变量与脑裂防护',
          level: 2,
          markdown: `在一个包含 $N$ 个节点的集群中，任一决议（选主或日志提交）都必须获得严格过半数节点确认 [1]：

$$
Q = \\left\\lfloor \\frac{N}{2} \\right\\rfloor + 1
$$

| 集群规模 $N$ | 多数派阈值 $Q$ | 最多容忍宕机节点数 | 任意两多数派最小交集 |
| :--- | :--- | :--- | :--- |
| 3 | 2 | 1 | 1 节点 |
| 5 | 3 | 2 | 1 节点 |
| 7 | 4 | 3 | 1 节点 |

因为任意两个多数派集合必然至少共享 1 个公共节点，网络分区发生后，**少数派分区内的旧 Leader 永远无法凑齐 $Q$ 个确认**来提交冲突日志。请在下方打开 5 节点模拟器，亲手制造 2 vs 3 脑裂分区验证这一结论。`,
        },
        {
          sectionId: 'log-safety',
          title: '日志匹配与分区愈合',
          level: 2,
          markdown: `当网络分区恢复后，旧 Leader 收到来自新 Leader 的更高任期心跳或 \`AppendEntries\` RPC，会立即退位为 Follower，并丢弃未达到多数派提交的本地脏日志 [1][2]：

\`\`\`ts
function onReceiveTerm(localTerm: number, incomingTerm: number): 'step-down' | 'keep' {
  if (incomingTerm > localTerm) {
    return 'step-down'; // 更新 currentTerm 并立刻切回 Follower
  }
  return 'keep';
}
\`\`\``,
        },
      ],
      citations: [
        {
          index: 1,
          title: 'In Search of an Understandable Consensus Algorithm (Raft)',
          url: 'https://raft.github.io/raft.pdf',
          domain: 'raft.github.io',
          snippet: 'Diego Ongaro 与 John Ousterhout 关于 Raft 选主安全性与日志匹配性质的原始论文。',
        },
        {
          index: 2,
          title: 'The Raft Consensus Algorithm — Interactive Visualization',
          url: 'https://raft.github.io/',
          domain: 'raft.github.io',
          snippet: 'Raft 协议官方指南、状态转换图与常见工程实现索引。',
        },
      ],
    },
  },
  'event-loop': {
    labSectionId: 'microtask-checkpoint',
    document: {
      id: 'demo-lesson-event-loop',
      sessionId: 'event-loop',
      title: 'JavaScript Event Loop 宏微任务调度机制',
      subtitle: '掌握调用栈、Microtask 检查点排空规则与 async/await 执行切分',
      discipline: 'JavaScript 运行时底层',
      status: 'ready',
      updatedAt: DEMO_UPDATED_AT,
      sections: [
        {
          sectionId: 'call-stack',
          title: '单线程调用栈与双级任务队列',
          level: 2,
          markdown: `浏览器与 Node.js 中的 JavaScript 主线程按**事件循环（Event Loop）**模型运转：同一时刻只执行调用栈（Call Stack）顶端的同步代码，异步回调分别进入宏任务队列与微任务队列等待调度 [1]。

\`\`\`mermaid
flowchart LR
  Macro["取出 1 个宏任务"] --> Stack["执行同步调用栈直至清空"]
  Stack --> Micro["彻底排空全部微任务队列"]
  Micro --> Render["按需触发浏览器渲染帧"]
  Render --> Macro
\`\`\``,
        },
        {
          sectionId: 'microtask-checkpoint',
          title: '微任务检查点与 Promise 调度实验',
          level: 2,
          markdown: `在每个宏任务执行完毕、调用栈清空的瞬间，引擎会立即执行**微任务检查点（Microtask Checkpoint）**——必须把队列里现有的以及执行途中新追加的全部微任务彻底清空，才会进入下一个宏任务 [1][2]。

| 任务类型 | 常见 API 示例 | 单轮 Tick 执行策略 |
| :--- | :--- | :--- |
| 同步脚本 | 普通函数调用、\`new Promise\` 构造体 | 立即压入调用栈执行完 |
| 微任务 (Microtask) | \`Promise.then\`、\`queueMicrotask\`、\`await\` 后续 | 调用栈清空后**全部排空** |
| 宏任务 (Macrotask) | \`setTimeout\`、I/O 回调、UI 事件 | 每轮 Tick **仅取 1 个** |

\`\`\`js
console.log('1: sync');
setTimeout(() => console.log('4: macrotask'), 0);
Promise.resolve().then(() => console.log('3: microtask'));
console.log('2: sync end');
\`\`\`

打开下方调度台实验，先独立预测异步代码输出，再逐拍单步验证调用栈与队列的流转。`,
        },
        {
          sectionId: 'starvation',
          title: '微任务饥饿与帧预算影响',
          level: 2,
          markdown: `假设当前屏幕刷新率为 $60\\text{ Hz}$，单帧渲染预算约为：

$$
T_{\\text{frame}} = \\frac{1000\\text{ ms}}{60} \\approx 16.67\\text{ ms}
$$

如果在 \`Promise.then\` 中递归无限调度新的微任务，微任务检查点将永远无法结束，从而阻塞后续宏任务与页面重绘，形成**微任务饥饿（Microtask Starvation）** [2]。`,
        },
      ],
      citations: [
        {
          index: 1,
          title: 'HTML Living Standard — Event Loops & Microtask Checkpoint',
          url: 'https://html.spec.whatwg.org/multipage/webappapis.html#event-loops',
          domain: 'html.spec.whatwg.org',
          snippet: 'WHATWG 规范中关于任务队列、微任务检查点与渲染更新步的权威定义。',
        },
        {
          index: 2,
          title: 'MDN Web Docs — In Depth: Microtasks and the JavaScript Runtime Environment',
          url: 'https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Microtask_guide/In_depth',
          domain: 'developer.mozilla.org',
          snippet: 'MDN 对微任务排空顺序与阻塞渲染风险的实战解析。',
        },
      ],
    },
  },
  'compound-interest': {
    labSectionId: 'rule-72',
    document: {
      id: 'demo-lesson-compound-interest',
      sessionId: 'compound-interest',
      title: '复利增长、通胀折现与 72 法则',
      subtitle: '从指数复利公式到实际购买力计算与翻倍时间心算直觉',
      discipline: '金融与经济学',
      status: 'ready',
      updatedAt: DEMO_UPDATED_AT,
      sections: [
        {
          sectionId: 'exponential',
          title: '单利与复利的指数剪刀差',
          level: 2,
          markdown: `单利只对初始本金计息，而复利把每一期收益并入下一期本金继续滚动 [1]。设本金为 $P$、年化收益率为 $r$、投资年限为 $t$：

$$
FV_{\\text{compound}} = P(1 + r)^t, \\qquad FV_{\\text{simple}} = P(1 + rt)
$$

当 $t$ 增大时，$(1 + r)^t$ 呈指数弯曲抬升，长期收益中绝大部分来自“利滚利”而不是最初本金。`,
        },
        {
          sectionId: 'rule-72',
          title: '72 法则与通胀折现实验',
          level: 2,
          markdown: `令 $(1 + r)^t = 2$ 两边取自然对数，可推导资产翻倍年限近似满足 **72 法则** [2]：

$$
t \\approx \\frac{\\ln 2}{\\ln(1+r)} \\approx \\frac{72}{100r}
$$

| 年化收益率 $r$ | 72 法则心算翻倍年限 | 精确对数计算年限 |
| :--- | :--- | :--- |
| 4% | 18.0 年 | 17.67 年 |
| 8% | 9.0 年 | 9.01 年 |
| 12% | 6.0 年 | 6.12 年 |

扣除通胀率 $\\pi$ 后，实际收益率遵循**费雪方程式** $1 + r_{\\text{real}} = \\frac{1+r}{1+\\pi}$。请在下方交互图中同步调节年化利率与通胀率滑块，直观感受名义财富与实际购买力的差距。`,
        },
      ],
      citations: [
        {
          index: 1,
          title: 'Investopedia — Compound Interest Explained',
          url: 'https://www.investopedia.com/terms/c/compoundinterest.asp',
          domain: 'investopedia.com',
          snippet: '复利计算公式、复利频率对终值的影响与常见金融应用。',
        },
        {
          index: 2,
          title: 'Federal Reserve — The Rule of 72 and Fisher Equation',
          url: 'https://www.stlouisfed.org/',
          domain: 'stlouisfed.org',
          snippet: '资产翻倍时间近似法则及扣除通胀后的实际利率分析框架。',
        },
      ],
    },
  },
  'harmonic-motion': {
    labSectionId: 'damping-regimes',
    document: {
      id: 'demo-lesson-harmonic-motion',
      sessionId: 'harmonic-motion',
      title: '简谐振动与阻尼衰减动力学',
      subtitle: '用二阶微分方程与阻尼比 ζ 统一理解弹簧振子、减震器与电路振荡',
      discipline: '自然科学与物理',
      status: 'ready',
      updatedAt: DEMO_UPDATED_AT,
      sections: [
        {
          sectionId: 'ode-model',
          title: '从胡克定律到阻尼二阶方程',
          level: 2,
          markdown: `质量为 $m$、弹簧刚度为 $k$、粘性阻尼系数为 $c$ 的一维振子满足牛顿第二定律 [1]：

$$
m\\ddot{x} + c\\dot{x} + kx = 0
$$

定义**固有角频率** $\\omega_0 = \\sqrt{k/m}$ 与无量纲**阻尼比** $\\zeta = \\frac{c}{2\\sqrt{km}}$，系统的全部动力学行为都由 $\\zeta$ 唯一决定。`,
        },
        {
          sectionId: 'damping-regimes',
          title: '三种阻尼状态与波形模拟',
          level: 2,
          markdown: `| 阻尼比范围 | 状态名称 | 典型物理直觉 |
| :--- | :--- | :--- |
| $0 < \\zeta < 1$ | 欠阻尼（Underdamped） | 围绕平衡位置往复振荡，振幅沿 $e^{-\\zeta\\omega_0 t}$ 衰减 |
| $\\zeta = 1$ | 临界阻尼（Critical） | **无过冲**并以最快速度回归平衡（减震器、闭门器） |
| $\\zeta > 1$ | 过阻尼（Overdamped） | 无振荡，但阻力过大导致缓慢爬行归位 |

打开下方模拟实验，点击「一键切换临界阻尼」并拖大阻尼系数 $c$，观察归位曲线由振荡变为平滑衰减的过程 [2]。`,
        },
      ],
      citations: [
        {
          index: 1,
          title: 'MIT OpenCourseWare — 8.03 Physics III: Vibrations and Waves',
          url: 'https://ocw.mit.edu/courses/8-03sc-physics-iii-vibrations-and-waves-fall-2016/',
          domain: 'ocw.mit.edu',
          snippet: 'MIT 振动与波动公开课对阻尼谐振子特征方程与包络衰减的推导。',
        },
        {
          index: 2,
          title: 'The Feynman Lectures on Physics — Harmonic Oscillator',
          url: 'https://www.feynmanlectures.caltech.edu/I_24.html',
          domain: 'feynmanlectures.caltech.edu',
          snippet: '费曼物理学讲义对瞬态衰减与临界阻尼物理图像的经典讲解。',
        },
      ],
    },
  },
  'earth-orbit': {
    labSectionId: 'solstice-comparison',
    document: {
      id: 'demo-lesson-earth-orbit',
      sessionId: 'earth-orbit',
      title: '地球自转、公转与四季成因',
      subtitle: '从晨昏线、黄赤交角到二分二至，用 3D 太阳-地球系统理解四季的真正成因',
      discipline: '天文学与地球科学',
      status: 'ready',
      updatedAt: DEMO_UPDATED_AT,
      sections: [
        {
          sectionId: 'rotation-daynight',
          title: '地球自转与昼夜晨昏线',
          level: 2,
          markdown: `地球自西向东自转一周约 24 小时。任意时刻，面向太阳的半球是**昼半球**，背向太阳的半球是**夜半球**，两者之间的分界就是**晨昏线** [1]。晨昏线所在平面始终与太阳光线垂直，随着地球自转，同一地点不断穿越晨昏线，于是形成昼夜交替。

| 运动 | 周期 | 直接产生的现象 | 关键参照 |
| :--- | :--- | :--- | :--- |
| 自转 | 约 24 小时 | 昼夜交替、晨昏线移动 | 地轴 |
| 公转 | 约 365.24 天 | 太阳直射点回归移动、四季更替 | 太阳与黄道面 |

在 3D 实验中暂停与开启自转，观察同一块大陆如何从被太阳照亮的昼半球转入夜半球，并注意晨昏线始终把地球分成明暗两半。`,
        },
        {
          sectionId: 'tilt-seasons',
          title: '23.44° 地轴倾角、黄赤交角与回归线',
          level: 2,
          markdown: `地球的自转轴并不垂直于公转轨道面（黄道面），而是倾斜约 **23.44°**，这个角度称为**黄赤交角**（地轴倾角）[2]。地轴在公转过程中保持指向基本不变，于是太阳直射点在一年中会在南北半球之间往返移动。

太阳直射点纬度可写成：

$$
δ = arcsin(sin ε × sin λ)
$$

其中 ε 是地轴倾角，λ 是公转位置相对春分点的角度。当倾角为 23.44° 时，太阳直射点最北到达**北回归线（23.44°N）**、最南到达**南回归线（23.44°S）**；南北极圈位于 66.56°，是极昼与极夜现象的边界。把倾角拖到 0°，直射点将永远停在赤道，四季随之消失。`,
        },
        {
          sectionId: 'solstice-comparison',
          title: '二分二至：太阳直射点与昼夜长短',
          level: 2,
          markdown: `**二分二至**标记了太阳直射点回归运动的四个关键位置 [3]：

| 节气 | 近似日期 | 太阳直射点 | 北半球昼夜 | 北回归线正午太阳高度 |
| :--- | :--- | :--- | :--- | :--- |
| 春分 | 3 月 20 日前后 | 赤道 | 昼夜平分 | 约 66.6° |
| 夏至 | 6 月 21 日前后 | 北回归线 | 昼最长、夜最短 | 90° |
| 秋分 | 9 月 23 日前后 | 赤道 | 昼夜平分 | 约 66.6° |
| 冬至 | 12 月 22 日前后 | 南回归线 | 昼最短、夜最长 | 约 43.1° |

正午太阳高度遵循 h = 90° − |φ − δ|（φ 为当地纬度，δ 为太阳直射点纬度）。夏至时北回归线正午太阳直射头顶，冬至时则只能斜射；同一束阳光被摊在更大的地表面积上，单位面积获得的能量就更少。请在下方进入 3D 实验，逐个点击二分二至并对比读数。`,
        },
        {
          sectionId: 'distance-myth',
          title: '四季成因不是日地距离远近',
          level: 2,
          markdown: `一个常见迷思是「夏天离太阳近，所以热」。事实上地球在 1 月初经过近日点、7 月初经过远日点，日地距离差异只有约 3%~4%，而北半球 1 月恰恰是冬季 [1]。如果四季由日地距离决定，南北半球的季节就不会相反。

四季冷暖主要由两个因素决定：**太阳直射角度**和**昼长**。直射时太阳高度角大，单位面积接收的太阳辐射更多；昼长越长，地表被加热的时间也越久。地球公转过程中地轴倾角让太阳直射点在南、北回归线之间往返，才使南北半球交替获得更多或更少的太阳能量。试着在实验里固定 23.44° 倾角，只改变公转日期：日地距离几乎不变，但北回归线正午太阳高度和北纬 40° 的昼长都会显著变化。`,
        },
      ],
      citations: [
        {
          index: 1,
          title: 'NASA Space Place — What Causes the Seasons?',
          url: 'https://spaceplace.nasa.gov/seasons/en/',
          domain: 'spaceplace.nasa.gov',
          snippet: '解释地球自转、地轴倾角与太阳直射角度如何共同造成昼夜和季节变化。',
        },
        {
          index: 2,
          title: 'NASA Earth Observatory — Milankovitch (Orbital) Cycles',
          url: 'https://earthobservatory.nasa.gov/features/Milankovitch',
          domain: 'earthobservatory.nasa.gov',
          snippet: '介绍地轴倾角、离心率与岁差等轨道参数及其对太阳辐射分布的影响。',
        },
        {
          index: 3,
          title: 'NOAA JetStream — The Seasons, the Equinox, and the Solstices',
          url: 'https://www.weather.gov/abr/jetstream/earth_seasons',
          domain: 'weather.gov',
          snippet: '二分二至的太阳直射点位置、昼夜长短与正午太阳高度变化。',
        },
      ],
    },
  },
};

/**
 * 获取指定内置免 Key 示例对应的轻量活教材定义。
 * @param demoId 内置示例唯一标识
 * @returns
 */
export function getDemoLesson(demoId: DemoId): DemoLessonEntry {
  return DEMO_LESSONS[demoId];
}
