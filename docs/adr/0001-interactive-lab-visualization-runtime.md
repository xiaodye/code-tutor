# 交互课件可视化运行时选型（提案）

- **状态**：提议中（Proposed），待评审
- **日期**：2027-01-01
- **范围**：交互课件 iframe 沙箱内的 2D / 3D 渲染方式与第三方可视化库选型
- **关联**：[设计哲学与核心差异化](../design-rationale.md)

**建议结论**：继续以原生 Canvas 2D、SVG 与 Chart.js 作为标准 2D 路径，Three.js 保持按需离线注入；暂不默认引入 Konva、React、ECharts 或 AntV。若后续数据证明某类课件确有需要，再按“固定版本 + 离线 vendor + 条件注入 + 主题与生命周期托管”的规则增量引入。

> 本文是提案，不代表选型变更已经实施。文中的“现状”均以仓库代码为准，“建议”需要按[验证计划](#验证计划)取得结果后再转为正式决策。

## 背景

围绕“AI 生成的交互课件如何更稳定”，本轮讨论依次评估了以下问题：

1. Canvas 2D 引入 Konva 等场景图库，能否让 Agent 生成更稳、代码更少；
2. 有哪些比 Konva 更轻的 2D 库；
3. DeepTutor 如何做交互可视化，是否值得借鉴；
4. 我们已经在用 Chart.js，为什么不能直接享受 DeepTutor“模型只输出 JSON”的收益；
5. 换成 ECharts、AntV 等图表库是否更好；
6. 通过 CDN 引入 React、无需打包器生成课件，是否更稳。

这些问题有一个共同点：决定稳定性的往往不是“换哪个库”，而是**生成输出被约束到什么程度、渲染生命周期和主题由谁负责、错误能否被可靠校验和修复**。

## 现状与约束

### 交互课件的运行方式

- 课件由主 Agent 通过课件读写工具提交一份完整单文件 HTML（工具内确定性静态校验通过后才保存，已有源码按需读取），注入 iframe 的 `srcDoc` 运行，仅授予 `allow-scripts`（不透明源）。React 只在宿主应用里，课件 iframe 内没有 React。
- 宿主在 `srcDoc` 头部注入：
  - 主题 CSS 变量（`--ct-*`）与 Design Kit 样式；
  - KaTeX、Mermaid、Chart.js；
  - 仅当内联脚本/事件处理器中出现 `THREE` 时才注入 Three.js。
- 课件通过 `window.TutorBridge` 回传状态、里程碑，并订阅主题变化；宿主负责最终校验与写入数据库。
- 校验器禁止 `http://`、`https://`、协议相对的 `<script src>` / `<link href>` 以及内联脚本中的外部 ESM 静态/动态导入。**离线、无 CDN 是现有沙箱的硬约束**，不是临时限制。
- 运行时错误由 `window` 的 `error` 与 `unhandledrejection` 捕获，并在课件旁展示可复制的诊断（标题、消息、可用行列号、默认折叠的堆栈）；宿主不会自动发起模型回合或修复，学习者自行决定何时把诊断带回私教对话请求修复。**`console.warn/error` 不会进入这套诊断**，这一点在评估 ECharts 等“错误时倾向于警告并局部不渲染”的库时很关键。

关键实现：[build-srcdoc.ts](../../apps/web/src/sandbox/build-srcdoc.ts)、[SandboxFrame.tsx](../../apps/web/src/sandbox/SandboxFrame.tsx)、[lab-html-validator.ts](../../apps/server/src/agent/lab-html-validator.ts)、[lab-subagent.ts](../../apps/server/src/agent/lab-subagent.ts)、[lab.service.ts](../../apps/server/src/services/lab.service.ts)。

### Chart.js 目前怎么用

- 生成提示词要求默认保持 Canvas 2D / SVG / Chart.js 2D 表达，仅当三维视角确有必要时才启用 Three.js。
- Chart.js 以 `window.Chart` 全局对象注入；**完整 HTML 与调用代码由模型生成**，模型在脚本里自行读取 `--ct-*` 变量，并自行调用 `new window.Chart(canvas.getContext('2d'), { ... })`。
- 生命周期由课件脚本负责：示例[复利课件](../../apps/web/src/demos/compound-interest-lab.ts)每次参数变化都 `chart.destroy()` 后重建；主题重绘依赖课件代码监听 `TutorBridge.onThemeChange` 并重新读取 CSS 变量。
- 当前没有“模型只输出 JSON 配置、宿主渲染”的 chart 类型，也没有统一的图表包装层。

### 一个待核实的现状问题

按代码路径看，内置[复利课件](../../apps/web/src/demos/compound-interest-lab.ts)与[简谐振动课件](../../apps/web/src/demos/harmonic-motion-lab.ts)使用 `window.addEventListener('theme-change', ...)`，但沙箱是通过 `TutorBridge.onThemeChange` 回调分发主题变化，并未派发名为 `theme-change` 的 DOM 事件。这可能导致这两个内置 Demo 在宿主切换明暗主题时不实时重绘；应另开修复或先核实。该问题也是“生命周期与主题应由统一运行时托管”的现实例证。

## DeepTutor 的参照

以下基于 HKUDS/DeepTutor 的 `main` 分支（`514d192`，2026-12-29）：

- Visualize 有显式的渲染类型目录：`svg`、`chartjs`、`mermaid`、`mindmap`、`html`，另有 Manim（服务端渲染成视频）和可选安装的 GeoGebra（含 3D 几何）。没有把 Konva 或通用 Three.js 作为核心类型。
- 分析阶段先选类型：能静态图解决的不生成交互页；只有“交互动效 + 状态变化 + 图文混合”才走 `html`；Manim 仅在明确需要动画/视频时选择。
- 各类型有独立输出约定：
  - SVG 用一个 SVG 元素与宿主预置样式类（文字、颜色、箭头），宿主负责明暗主题；本地做严格 XML 解析与 `viewBox` 校验，并要求 `<title>` / `<desc>`。
  - Chart.js 只输出严格 JSON 配置（不允许函数回调、注释、尾逗号），由宿主 `new Chart()` 渲染；宿主负责画布、主题、销毁与错误提示。
  - HTML 仍是完整单文件，放入 `allow-scripts` 的 null-origin iframe；校验强制 doctype/html/body/script、viewport、教学控件、重置与可访问性标签。
  - 插件可视化类型用 `visualizer.json` 声明入口与 JSON Schema，payload 先做本地校验；渲染器只能运行脚本，不能带后端代码。
- 流程为“分析 → 生成 → 本地确定性校验 → 定向修复”，本地校验能发现的问题不调用 LLM。
- DeepTutor 的 HTML 类型允许从有限 CDN 加载库（推荐 Chart.js、d3 + topojson），这与 WarmTutor 的纯离线约束不兼容，不能直接照搬。

**可借鉴的**：用类型化契约收窄输出空间；能由宿主托管的主题、尺寸、生命周期就由宿主托管；把校验从“代码能运行”推进到“产物符合类型契约”。

**不直接照搬的**：严格 JSON 图表路径会放弃函数回调、动态交互与 `TutorBridge` 状态同步；其 React 在宿主侧渲染受信任 payload，并不是“让模型生成 React via CDN”。

参考：[visualizers/builtin.py](https://github.com/HKUDS/DeepTutor/blob/514d192bbfa519726a69214016abbd80fce349e9/deeptutor/visualizers/builtin.py)、[code_generator_agent.yaml](https://github.com/HKUDS/DeepTutor/blob/514d192bbfa519726a69214016abbd80fce349e9/deeptutor/agents/visualize/prompts/en/code_generator_agent.yaml)、[visualize/utils.py](https://github.com/HKUDS/DeepTutor/blob/514d192bbfa519726a69214016abbd80fce349e9/deeptutor/agents/visualize/utils.py)、[visualizers/README.md](https://github.com/HKUDS/DeepTutor/blob/514d192bbfa519726a69214016abbd80fce349e9/deeptutor/visualizers/README.md)、[VisualizationViewer.tsx](https://github.com/HKUDS/DeepTutor/blob/514d192bbfa519726a69214016abbd80fce349e9/web/components/visualize/VisualizationViewer.tsx)。

## 方案评估

### 1. Canvas 2D 与场景图库（Konva 等）

Konva 的真实收益集中在**交互对象**：命中检测、拖拽、选中、变换、分组、层级与事件系统。对“拖拽节点组成图”“拖动几何构型”这类课件，它能明显减少手写命中与坐标换算代码；它不解决算法状态、教学逻辑与数据计算错误。

对连续动画、粒子、物理场或原生 Canvas 曲线，Konva 反而可能更重：需要维护场景图节点，性能与代码量都不占优；用 Canvas 2D 直接绘制更短、更快。并且引入 Konva 也会新增失败面：Stage 容器尺寸、图层重绘、销毁、主题重绘、版本 API 差异，以及模型混用 React-Konva 与 vanilla Konva。Konva 的成功归因更多来自“模型对它熟悉 + API 覆盖面合适”，不是“场景图天然更稳”。

**建议**：不默认引入。只有当课件运行数据表明拖拽/命中类失败频繁时，才按需注入 Konva，固定版本并补充主题、销毁与清理约定，再通过对照数据决定是否启用。

### 2. React via CDN、无打包器

“React 通过 CDN 引入、不需要打包器”需要先拆开看：

- React 19 已移除 UMD 构建，官方推荐 ESM CDN；这要求放开外部 ESM，违反现有离线校验与纯离线约束。
- React 18 UMD + ReactDOM 仍可用，但需要自带运行时；无 JSX 时可用 htm（约 1 KB）或 `React.createElement`。
- JSX + Babel Standalone 约 3 MB（gzip 约 643 KB），每个 iframe 都要现场编译；且 `<script type="text/babel">` 不在现有 `vm.Script` 语法预检范围内，编译错误只能运行时暴露。不推荐。
- 若自托管，React 18 + ReactDOM 约 138 KB（gzip 约 46 KB）；Preact + hooks 约 14 KB（gzip 约 5 KB），htm 另约 1 KB，是更轻但模型熟悉度稍低的替代。

React 不会帮助 Canvas / Three 的每帧绘制，也不能消除算法与教学逻辑错误。它能帮助的是**UI 状态与多面板组合**，但会引入新的典型错误：条件调用 hooks、stale closure、effect 依赖、卸载清理、canvas/Three 初始化时序；生产版 React 的压缩错误码与堆栈也不利于学习者复制诊断与后续对话修复链路。对目前大量“滑块 + Canvas 曲线”的课件，React 版本通常比原生 DOM 版本更长、出错方式更多。

**建议**：不默认切换到 React。只有当 UI 型课件（多步骤测验、复杂参数面板、表单/结果视图）的失败数据明显集中在手写 DOM 状态同步时，才评估自托管 React 18 UMD + htm（或更轻的 Preact）并以 ErrorBoundary、统一引擎/UI 分离模板和对照实验为前提。

### 3. Chart.js：继续写 JS，还是改成 JSON + 宿主渲染

DeepTutor 的 Chart.js 稳定性并非来自 Chart.js 本身，而来自：

1. 输出严格 JSON，解析失败可以在本地确定性校验阶段发现；
2. 宿主拥有 canvas、`new Chart`、主题、销毁与错误 UI，模型不写生命周期代码；
3. 配置校验（type 白名单、datasets 非空、label/data 存在）集中在一处。

如果 WarmTutor 继续由模型写 HTML + JS，只换图表库或只把配置改成 JSON，不等于获得这些收益。尤其 WarmTutor 的课件需要滑块联动、步骤推演与 `TutorBridge.syncState`，纯 JSON 图表无法单独表达这些交互；DeepTutor 也把交互页单独归到 `html` 类型，而不是让 Chart.js 类型承担交互。

**建议**：

- 标准图表继续使用 Chart.js；它是当前 API 面最小、模型最熟悉、体积最合适的选择。
- 优先做一个薄的沙箱包装层（例如 `window.WarmChart.mount(container, config)`）：内部仍使用 Chart.js，接收 JS 配置对象（保留函数回调能力），统一负责 canvas、`getComputedStyle` 读取 `--ct-*`、`TutorBridge.onThemeChange` 重绘、`ResizeObserver`、`destroy()` 与异常上报。模型只负责配置，不碰生命周期。包装层保持薄且兼容原生 Chart.js 配置，避免发明需要重新学习的新 API。
- 若后续确认存在大量“纯展示、无交互”的图表类课件，再增加一个严格 JSON + 宿主渲染的 chart 类型，并配套白名单校验。它是可选类型，不替代交互型 HTML 课件。

### 4. ECharts / AntV / 其他图表库

#### 体积参考（2027-01-01 实测）

以下为各包当前最新稳定版 UMD / min 全量构建的体积，按“未压缩 / gzip”列示；按需构建可缩小，但需要自行维护构建产物与版本清单。

| 库 | min / gzip | 定位与主要风险 |
|---|---|---|
| Chart.js 4 | 220 KB / 74 KB | 标准图表；API 小、模型熟悉；高级交互需插件/自定义 |
| ECharts 6.1 | 1.1 MB / 360 KB | 声明式 `option`、复杂图表与交互丰富；option 面大、版本行为变化、错误可能只打印警告 |
| AntV G2 v5 | 1.06 MB / 323 KB | 图形语法、分析型图表；G2 4→5 API 变化大，模型易混用旧写法 |
| AntV G2Plot | 1.0 MB / 279 KB | 基于 G2 4.x 的高层封装；官方不再基于 G2 v5 出 v3，属于遗留路线 |
| AntV G6 | 1.35 MB / 382 KB | 图编辑/网络图；专用于图算法课件时才有优势，API 变化同样大 |
| uPlot | 49 KB / 21 KB | 极轻的时序图；能力窄、模型熟悉度低 |
| Plotly.js | 4.45 MB / 1.3 MB | 科学图表丰富；体积过大，不适合每个 iframe 加载 |

其他已评估但不推荐的 2D 方案：Two.js（205 KB / 52 KB）、Fabric 6（308 KB / 92 KB）、PixiJS 8（898 KB / 252 KB，WebGL 2D）、ZRender 5（210 KB / 71 KB）、Paper.js core（203 KB / 68 KB）、D3 7 全量（274 KB / 90 KB，数据驱动 SVG 而非图表库）。Zdog（29 KB / 7 KB）只做伪 3D、anime.js（16 KB / 6 KB）只是动画库，均不能替代交互场景库；Konva 9 为 171 KB / 50 KB，是认真做交互的场景库中相对轻的一个。

#### 结论

- **ECharts** 是“复杂图表”场景唯一值得作为按需第二图表库的候选：热力图、缩放/框选、多坐标轴、标注、关系/时间轴等能力明显强于 Chart.js；声明式 `option` + `setOption` 也可能让复杂图表的代码更短。但它有更大的配置面、v5→v6 的默认行为变化，以及“警告但不抛错”的静默失败问题（现有运行时错误监听不到）。若引入，必须固定 6.x 具体版本、离线托管、写出标准写法，并补充对 `console.error` 的过滤采集或渲染结果检测。
- **AntV G2 v5** 不作为默认推荐：API 版本演进带来的混用风险高于它的稳定性收益。G2Plot 不应新引入（基于 G2 4.x，官方指向 Ant Design Charts，而后者偏 React 生态）。G6 只在明确的图编辑/网络图课件成为一类需求时单独评估。
- **uPlot** 只在纯高频时序曲线场景有价值，不作为通用图表库。Plotly 体积不可接受。D3 适合自定义 SVG/数据可视化，但不是“更稳的图表库”，应作为特定需求的按需选项。

## 建议决策

### 默认路径（保持现状）

| 课件内容 | 默认渲染方式 | 说明 |
|---|---|---|
| 连续动画、粒子、物理场、算法步进 | 原生 Canvas 2D | 最小依赖、最直接；避免为每帧对象建场景图 |
| 几何关系、示意与文字标注 | 原生 SVG / DOM | 主题与可访问性好，代码可检查 |
| 标准统计图表 | Chart.js（当前由生成 JS 调用） | 保留交互与回调能力；优先补统一包装层 |
| 三维空间、分子、天体、立体结构 | Three.js（离线按需注入） | 仅在确需三维观察时启用；保留 WebGL 降级与主题同步 |

### 新增第三方库的准入规则

1. 固定精确版本，明确许可证；使用现有离线 vendor 模式（`sync-vendor-assets` 或等价的离线构建），不运行时依赖 CDN。
2. 能条件注入的库按需注入（参考 Three.js 的 `referencesThreeRuntime` 检测）；同时准备 WebGL/运行库不可用时的降级。
3. 必须有统一的主题、尺寸、销毁与异常上报约定；优先由沙箱模板或薄包装层托管，而不是交给模型每次重写。
4. 同步更新生成提示词的“2D/3D/图表选型规则”、校验规则与 e2e/集成测试；提示词必须说明固定版本的标准写法，避免模型混用版本。
5. 引入前先有对照数据证明收益（至少覆盖失败率、输出体积、运行时表现与交互正确性），不接受“它功能更多所以更稳”的推断。

### 暂缓与触发条件

| 方案 | 当前决定 | 重新评估的触发条件 |
|---|---|---|
| Konva | 暂不引入 | `interactive_labs` 的运行时错误数据显示拖拽、命中、变换类问题高频；或拖拽型课件需求成为主线 |
| React via CDN / React+htm | 暂不引入；不允许 CDN | UI 型课件失败集中在复杂状态与 DOM 同步；以自托管运行时完成对照验证 |
| Chart.js JSON + 宿主渲染 | 暂不作为主路径，优先薄包装层 | 纯展示型图表占比高，且需要更严格的确定性校验 |
| ECharts | 暂不引入 | 出现 Chart.js 明显吃力的复杂图表类型，且对照数据证明生成更稳、代码更短 |
| AntV G2 / G6 | 暂不引入 | 出现明确的 G2 专属分析图形或图编辑需求，并完成版本/写法风险验证 |

## 验证计划

### 先看真实失败分布

在决定扩展任何库之前，统计 `interactive_labs` 的 `status`、`last_error` 与 `repair_count` 分布，区分问题属于：

- 命中检测/拖拽/坐标换算；
- Chart.js 生命周期、主题同步、canvas 获取；
- 图表配置语义错误；
- 状态逻辑、算法逻辑或数据计算；
- DOM 空指针/事件绑定；
- 其他。

如果失败主要集中在算法逻辑或 DOM 空指针，换绘图库不会解决；如果命中/拖拽类问题突出，再验证 Konva 的收益才有意义。

### 对照实验

选 4–6 个代表题（标准折线/柱状图、交互调参图表、复杂多轴或缩放图、拖拽节点图、UI 多步骤测验），在相同目标与相同提示词约束下，对比：

1. 原生 Canvas 2D + Chart.js（现状）；
2. Chart.js + 薄包装层（`WarmChart`）；
3. 按需引入的 Konva（拖拽类）；
4. ECharts（复杂图类）；
5. React 18 UMD + htm（UI 重类，仅作为一次性实验）。

每组多次采样，至少统计：

- 首次 HTML/配置校验通过率与输出长度（含截断率）；
- 运行时错误出现率、诊断复制率与用户发起修复的成功率；
- 静默渲染失败（`console.warn/error`、画布空白、图表局部缺失）的比例；
- 交互正确性、`TutorBridge` 状态回流与主题切换的一致性；
- 视觉可读性与教学表达质量。

## 后续事项

1. 实现 `WarmChart` 薄包装层的实验版本，覆盖 `destroy/update`、主题重读、resize 与错误上报，并保持与原生 Chart.js 配置兼容；
2. 核实并修复内置[复利课件](../../apps/web/src/demos/compound-interest-lab.ts)与[简谐振动课件](../../apps/web/src/demos/harmonic-motion-lab.ts)的 `theme-change` 监听与沙箱桥接不一致问题；
3. 按[验证计划](#验证计划)采集数据并更新本文状态；如果采纳，将状态改为 Accepted，并把最终选型写入生成提示词与测试；
4. 任何放开 CDN、外部 ESM 或引入 React 运行时的提议，都应单独开 ADR，明确对离线保证、安全边界与 e2e 稳定性的影响。
