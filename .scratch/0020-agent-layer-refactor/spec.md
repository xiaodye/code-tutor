# 服务端 Agent 子系统分层重构规格说明书

Status: ready-for-agent

## Problem Statement

当前 WarmTutor 服务端的 `agent` 目录名不副实：里面只有 5 个很薄的 Pi SDK 适配片段（合计不足 300 行），开发者打开 `agent` 目录根本看不出这个系统的 Agent 具备哪些工具、如何组装上下文、如何执行对话循环，也看不清模型适配、提示词和独立子调用之间的关系。

与此同时，真正决定 Agent 行为的全部核心代码都混杂在业务服务层里：

1. **私教业务服务承担了过重的 Agent 编排职责**：长达 1,200 余行的私教服务把会话校验、数据库回合读写、中止句柄管理，与 7 个内联闭包工具定义、参数 schema、工具展示文案表、工具结果摘要映射表、历史回合投影、`convertToLlm` 动态上下文注入、活教材流式参数追踪、后台课件任务调度以及 Pi 事件监听全部揉在一个巨型执行函数里。
2. **事件推送与状态累加高度分散**：全链路有数十处零散的 SSE 发布调用分布在工具执行体、辅助回调、后台任务和事件订阅器中；工具内部既直接触发 SSE 推送，又不断修改多个共享可变数组与局部引用，新增或修改一个工具往往需要同步改动多处隐式耦合点。
3. **工具未利用 Pi 1.x 原生并发与幂等声明**：只读联网调研工具与写状态工具（活教材与交互课件写入）均未声明执行模式，在 Pi 1.x 默认并发执行策略下存在同轮写工具并发竞争的隐患；同时工具的 UI 展示标签和结果摘要散落在工具定义之外，无法做到单文件自描述。
4. **AI 子系统资产割裂**：提示词模板与加载器、活教材增量流追踪器、交互课件 HTML 强校验器以及课件生成/迭代/自愈的「独立子调用 → 强校验 → 定向重试」管线散落在 `agent` 目录之外的多个位置，服务层与 AI 编排层边界模糊。

## Solution

将服务端的全部 AI 编排资产彻底收拢进 `agent` 目录，形成**自包含、扁平轻量、贴合 Pi 1.x 原生心智模型**的 Agent 子系统，并保持对外 HTTP 接口、SSE 协议、数据库结构与教学行为 100% 等价：

1. **三子目录 + 顶层编排的轻量分层**：在 `agent` 下仅保留三个天然属于多文件集合的子目录——`model/`（模型适配运行时与独立子调用基座）、`prompts/`（全部提示词 Markdown 资产与模板展开器）与 `tools/`（单工具单文件的原生 Pi 工具工厂）——主对话 Agent 编排、上下文工程、活教材增量流追踪、课件独立子 Agent 管线与 HTML 校验器扁平置于 `agent` 顶层，并由 `agent/index` 统一暴露对外门面。
2. **直接拥抱 Pi 1.x 原生 `AgentTool`，不加多余包装层**：每个工具独立一个文件（直接以动作名命名，不加冗余的 `.tool` 后缀），通过原生工厂函数返回 Pi `AgentTool`；直接使用 Pi 原生的 `executionMode`（只读调研工具声明 `'parallel'`，写状态工具声明 `'sequential'`）、`replay`（`'safe'` / `'never'`）、`label`（内聚进行中文案）、`onUpdate`（过程进度）与 `details`（结构化终态结果与展示摘要），彻底消灭分散的全局标签表与结果摘要映射表。
3. **工具零传输层感知 + 单一 `AsyncGenerator` 事件流出口**：工具只接收极简纯依赖上下文，不再持有任何 SSE 总线、`emit` 回调、变更卡/调研步骤累加器、活教材流追踪器或后台课件调度器；主对话 Agent 在唯一一处消费 Pi 事件流并收口活教材补尾与后台异步课件任务，对外暴露单一的 `AsyncGenerator<TutorSsePayload>`；私教业务服务瘦身为单一 `for await` 消费循环，在全链路唯一一处完成状态归并与写入 Redis SSE 总线。
4. **课件子 Agent 与业务状态机解耦**：将交互课件的提示词组装、独立子调用、HTML 强校验与失败定向重试抽离为独立子 Agent 模块，让课件业务服务退回纯数据库持久化、状态机流转与自动修复熔断协调。
5. **彻底清理旧路径，不留兼容壳**：同步迁移并删除旧的平铺适配器、旧提示词目录与散落在服务层的纯 AI 工具模块，更新构建资产拷贝脚本、测试引用与架构文档，确保仓库只存在一套清晰入口。

## User Stories

1. 作为维护者，我希望打开服务端 `agent` 目录后一屏就能看清模型适配、提示词、工具集、上下文工程、主对话编排和课件子管线的完整结构，从而不再需要翻阅上千行服务代码才能理解 Agent 做了什么。
2. 作为维护者，我希望 `agent` 目录只为真正的多文件集合建立子目录（`model/`、`tools/`、`prompts/`），避免为十来行的小文件或单一子模块套多层空壳目录，从而保持目录树轻量且易导航。
3. 作为维护者，我希望模型运行时、模型目录解析、流函数类型与未完成停止原因判断收敛在 `model/` 下的内聚模块中，而不是散落成多个只有几行代码的平铺文件，从而减少跳转成本。
4. 作为维护者，我希望所有系统提示词 Markdown 文件与模板展开逻辑统一归属于 `agent/prompts/`，这样 AI 提示词资产与消费它们的 Agent 代码位于同一子系统内。
5. 作为构建维护者，我希望生产构建的提示词资产复制脚本同步指向新的 `agent/prompts/` 目录，从而保证编译后的生产产物在运行时仍能正确加载全部 Markdown 提示词。
6. 作为维护者，我希望每个私教工具都有独立且以工具行为命名的单个文件（不带多余的 `.tool` 后缀），从而扫一眼 `tools/` 目录即可知晓 Agent 具备的全部能力。
7. 作为维护者，我希望新增一个私教工具时只需在 `tools/` 下新增一个文件并在统一装配入口中注册，而无需修改主对话编排循环或私教业务服务。
8. 作为维护者，我希望工具直接以工厂函数返回 Pi 1.x 原生 `AgentTool`，不额外引入自定义 `ToolDefinition` 包装对象和适配转换层，从而消除两套并行概念的维护负担。
9. 作为维护者，我希望工具参数继续直接使用 `@earendil-works/pi-schema` 定义并沉淀公共 schema 辅助函数与复用子 schema，从而与 Pi 1.x 零转换集成且避免双重校验漂移。
10. 作为维护者，我希望只读联网调研工具（`web_search`、`fetch_webpage`）直接声明 Pi 原生 `executionMode: 'parallel'` 与 `replay: 'safe'`，从而允许安全的并发检索与抓取。
11. 作为维护者，我希望所有写状态工具（`create_living_textbook`、`patch_living_textbook`、`generate_interactive_lab`、`create_interactive_lab`、`update_interactive_lab`）直接声明 Pi 原生 `executionMode: 'sequential'` 与 `replay: 'never'`，从而在模型同轮触发多个写工具时避免并发写库竞争。
12. 作为维护者，我希望每个工具的开始展示文案直接内聚在 Pi 原生 `label` 字段上，从而彻底删除分散在业务服务顶部的全局工具标签映射表。
13. 作为维护者，我希望每个工具的执行结果摘要直接内聚在工具返回值 `details` 中，从而彻底删除分散在业务服务里的集中式 `summarizeToolExecution` 分支表。
14. 作为维护者，我希望工具函数内部完全不感知 Redis SSE 总线、不调用 `emit`、也不直接操作变更卡数组或调研步骤数组，从而让每个工具都退化为清晰易测的纯业务动作。
15. 作为维护者，我希望工具执行中的过程进度（例如开始联网检索或开始抓取网页）通过 Pi 原生 `onUpdate` 上报，终态产物（活教材、课件、变更卡、调研步骤、摘要）通过返回值 `details` 回传，从而全部汇入统一的 Agent 事件通道。
16. 作为维护者，我希望活教材流式参数补尾与后台交互课件异步拉起统一由主 Agent 运行时在工具执行结束时收口，从而不再把 `lessonStreamTracker` 或 `scheduleBackgroundLab` 塞进工具上下文中。
17. 作为维护者，我希望工具执行上下文只包含少量稳定的领域依赖（会话 ID、回合 ID、模型配置、当前活跃课件读取器与可选仓储/服务），从而让工具依赖边界一眼清晰。
18. 作为维护者，我希望工具装配入口按调用方提供的可选依赖（活教材仓储、联网调研服务）决定挂载哪些工具，保持与现有条件启用行为完全一致。
19. 作为维护者，我希望历史回合到 Pi 消息的投影以及 `convertToLlm` 动态上下文注入（画布快照、已挂载实验摘要、里程碑事件、参考链接、活教材大纲、按需章节全文与划词引用）独立成纯模块，从而可以脱离数据库与 SSE 单独阅读和单元测试。
20. 作为维护者，我希望主对话 Agent 运行时对外只暴露一条标准 `AsyncGenerator<TutorSsePayload>` 事件流，从而用最地道的异步流接口取代零散回调。
21. 作为维护者，我希望私教业务服务瘦身为约 200 行的会话与回合生命周期协调层，通过唯一一个 `for await` 循环同时完成事件状态归并（正文、思考、工具调用、调研步骤、变更卡、最终课件 ID）与单点写入 Redis SSE 总线。
22. 作为维护者，我希望交互课件的提示词构造、独立 `pi-ai` 子调用、单文件 HTML 强校验与失败定向重试抽离为 `agent` 内的独立课件子 Agent 模块，从而使课件业务服务只负责持久化、状态机与自动修复熔断。
23. 作为维护者，我希望 `agent` 子系统对外通过统一门面导出公共能力，且内部零反向依赖 Redis SSE 总线、HTTP 路由或数据库底层客户端，从而保持清晰的单向依赖边界。
24. 作为维护者，我希望所有迁移走的旧文件与旧目录都被彻底删除，不保留任何 re-export 兼容壳，从而避免仓库残留双入口造成后续开发者困惑。
25. 作为维护者，我希望全部新增与重构的非 UI 函数、类型与接口遵循仓库 TSDoc 注释规范，从而在代码评审中满足硬性注释标准。
26. 作为测试作者，我希望所有既有后端集成测试继续通过最高层的 Pi 流接缝与网络接缝直接验证重构后的全链路，从而在不改测试协议的前提下证明对外行为 100% 等价。
27. 作为测试作者，我希望新增针对工具装配（条件挂载、并发与幂等元数据、`onUpdate` / `details` 契约）与动态上下文注入（大纲、按需全文、快照、划词、非持久化隔离）的轻量纯单元测试，从而锁死关键架构不变量。
28. 作为学习者，我希望私教流式对话、思考过程展示、活教材边写边读流式增量、交互课件占位与后台热加载、原地迭代、自修复熔断、自主联网调研轨迹、断线重连重放与随时中止在重构后体验完全一致。
29. 作为架构文档读者，我希望仓库架构说明与相关 ADR 中的模块分层与代码索引同步更新至重构后的 `agent` 结构，从而不会被过时路径误导。

## Implementation Decisions

### 1. Agent 子系统目标结构与职责边界

采用「三子目录 + 顶层编排」的扁平轻量化组织方式，将全部 AI 编排资产收拢于服务端 `agent` 子系统内：

- **统一门面（`agent/index`）**：导出供应用装配层、业务服务层与测试使用的公共符号（模型运行时与流类型、主对话流式运行入口、课件子 Agent 管线、HTML 校验器、提示词常量等）。
- **模型适配层（`agent/model/`）**：
  - `runtime`：收敛进程级 Pi 1.x `Models` 集合（仅注册 OpenAI、Anthropic、Google、DeepSeek）、默认绑定流函数、`resolvePiModel`（内置目录查询、产品别名复用、自定义 Base URL 覆盖与回退描述符构造）、`resolvePiApiKey`、`PiStreamScene`、`PiStreamFnFactory` 与未完成停止原因判定函数 `isIncompletePiStopReason`。
  - `subcall`：承载与主对话完全隔离的独立 `pi-ai` 子调用基座（含硬超时定时器、外部 `AbortSignal` 级联中止与空文本回退拼接）。
- **提示词资产层（`agent/prompts/`）**：
  - 迁入全部系统提示词 Markdown 片段与模板展开加载器，同步更新生产构建中的提示词复制脚本目标路径。
- **原生工具层（`agent/tools/`）**：
  - `types`：定义极简 `TutorToolContext`、结构化 `TutorToolDetails`、`openToolObject` 以及跨工具复用的子 schema（如 `lessonCitationSchema`）。
  - `index`：提供 `createTutorTools(ctx)` 统一装配函数，始终挂载 3 个交互课件工具，按 `ctx.lessonRepo` 存在性挂载 2 个活教材工具，按 `ctx.researchService` 存在性挂载 2 个联网调研工具。
  - 7 个单工具文件（`create-living-textbook`、`patch-living-textbook`、`generate-interactive-lab`、`create-interactive-lab`、`update-interactive-lab`、`web-search`、`fetch-webpage`），不带 `.tool` 后缀，每个文件导出一个原生 Pi `AgentTool` 工厂函数。
- **上下文工程层（`agent/context`）**：
  - 承载历史回合到 Pi 1.x 消息的投影函数与 `convertToLlm` 动态上下文注入工厂（画布快照、已挂载实验摘要、里程碑事件、用户消息提取的参考 URL、活教材精简目录大纲、划词或显式提及章节时的按需全文注入、划词引用元数据），保持临时注入不污染持久化回合正文。
- **主对话 Agent 编排层（`agent/tutor-agent` 与 `agent/lesson-stream-tracker`）**：
  - `lesson-stream-tracker`：迁入活教材 `toolcall_delta` 增量流追踪器，作为主对话 Agent 的内部协作模块。
  - `tutor-agent`：装配 Pi `Agent`，在唯一一处订阅 `AgentEvent`，对接 `lesson-stream-tracker`、工具 `onUpdate` / `details`、以及后台异步课件生成任务，对外暴露单一 `AsyncGenerator<TutorSsePayload>`。
- **独立课件子 Agent 层（`agent/lab-subagent` 与 `agent/lab-html-validator`）**：
  - `lab-html-validator`：迁入单文件 HTML 提取与强校验逻辑（结构闭合、内联脚本语法预检、禁用外链 CDN/ESM、未完成停止原因拦截等）。
  - `lab-subagent`：封装交互课件的首次生成/重新生成、原地增量迭代与 Self-Healing 自修复三条子调用管线，统一复用「独立子调用 → 强校验 → 失败携带违规清单定向重试 1 次（含长度截断精简规则）」防线。

### 2. 原生 Pi `AgentTool` 与工具上下文契约

工具层不引入自定义 `ToolDefinition` 包装类或适配器，直接以 Pi 1.x 原生 `AgentTool` 为唯一工具协议：

- **原生调度与安全声明**：
  - `web_search`、`fetch_webpage` 声明 `executionMode: 'parallel'` 与 `replay: 'safe'`；
  - `create_living_textbook`、`patch_living_textbook`、`generate_interactive_lab`、`create_interactive_lab`、`update_interactive_lab` 声明 `executionMode: 'sequential'` 与 `replay: 'never'`。
- **UI 文案内聚**：
  - 工具 `label` 字段直接承载面向前端的进行中提示文案（供 `tool_start` 事件读取），不再维护全局 `TOOL_LABELS` 映射表；
  - 工具执行返回值 `details` 采用统一的 `TutorToolDetails` 结构，携带 `summary` 及工具产出的领域载荷，供 `tutor-agent` 在 `tool_execution_end` 生成 `tool_end` 摘要与对应领域事件，不再维护全局 `summarizeToolExecution` 分支表。
- **极简纯依赖上下文与结构化 `details` 约定**（以下类型形状为本次讨论确认的核心接口契约）：

```ts
export interface TutorToolContext {
  sessionId: string;
  turnId: string;
  modelConfig: ModelConfig;
  getActiveLabId: () => string | null;
  labService: LabService;
  lessonRepo?: LessonRepository;
  researchService?: ResearchService;
}
```

- **工具零传输层感知**：
  - 调研类工具在发起外部请求前通过 Pi 原生 `onUpdate` 上报 `running` 态的调研步骤，在结束时通过 `details` 回传 `done` / `skipped` 态调研步骤与摘要；
  - 活教材创建与局部修订工具只负责持久化活教材，通过 `details` 返回保存后的 `lesson`、`affectedSectionIds`、`changeKind`、`changeCard` 以及可选的占位课件与后台生成规格；
  - 新增课件占位工具只负责写入 `generating` 占位记录，通过 `details` 返回 `placeholder` 与后台生成规格，由 `tutor-agent` 在处理 `tool_execution_end` 时拉起 `populateLabPlaceholder` 后台任务并把后续 `lab_generated` / `lesson_change_card` / `lab_healing_status` 汇入同一条事件流；
  - 严禁任何工具将完整 HTML 或整篇活教材正文塞回给主对话模型，回传给模型的 `content` 保持精简元数据契约不变。

### 3. 单一事件流出口与服务层瘦身边界

- **主对话 Agent 对外契约**：`runTutorAgent` 返回一个 `AsyncGenerator<TutorSsePayload>`（并支持传入外部 `AbortSignal` 级联中止底层 Pi `Agent` 与回合内派生的后台课件子调用）。主 Agent 在 `agent.prompt` 正常完成后等待同回合启动的后台课件任务结束，再根据中止信号与最终助手消息的 `stopReason`（含 `isIncompletePiStopReason` 检测）产出对应的终态事件（`turn_completed` / `turn_aborted` / `error`）。
- **私教业务服务瘦身**：私教服务只负责校验会话归属与输入合法性、回退/同步最新画布快照、更新会话标题与模型元数据、创建 `user`/`assistant` 回合记录、维护 `activeTurns` 中止句柄、处理兜底 DB 中止，以及通过单一 `for await` 循环消费主 Agent 事件流（同时归并落库所需状态并在全链路唯一一处调用 `sseBus.publish`），回合结束后持久化最终回合状态并释放活跃句柄。
- **课件业务服务瘦身**：课件服务保留所有对外方法签名不变（`createLabPlaceholder`、`populateLabPlaceholder`、`generateLab`、`regenerateLab`、`iterateLab`、`getLab`、`syncSnapshot`、`healLab`），仅负责数据库读写、状态机迁移、`maxRepairs` 硬性熔断与自修复进度回调，把提示词构建、独立子调用与 HTML 校验重试全部委托给 `agent/lab-subagent`。

### 4. 依赖方向与清理策略

- **单向依赖约束**：`agent/` 可以依赖 `@warm-tutor/shared`、`@earendil-works/*`、以及通过参数或端口注入的领域仓储/服务类型；严禁反向导入 Redis SSE 总线、Hono 路由或数据库客户端连接模块。
- **一步到位清理**：删除所有迁移前的旧文件与旧目录，不保留旧路径的 re-export 兼容壳；同步更新服务端构建脚本、全部内部与测试导入路径以及架构说明文档与相关 ADR。

## Testing Decisions

### 1. 什么构成好测试

- **只测外部行为，不测内部实现细节**：集成测试通过 HTTP 接口、SSE 事件流和 PostgreSQL 持久化结果断言端到端行为；单元测试通过模块公开函数的输入/输出断言契约（如挂载的工具列表、原生并发属性、上下文注入后的消息内容），不耦合内部私有状态变量或调用次序细节。
- **坚持既有最高层接缝，不新增额外测试接缝**：后端集成测试继续只在最外层注入 `AppDependencies.streamFnFactory` 与 `researchOptions`，运行真实 PostgreSQL、Redis、BullMQ 与 Hono，确保重构后的整个 `agent` 子系统在真实基础设施下端到端验证。

### 2. 被测模块与验证覆盖

- **既有端到端集成测试（全量回归，不改协议）**：
  - 私教流式对话、断线重放、思考流、工具轨迹与优雅中断测试；
  - 活教材首轮流式增量创建、章节局部修订与撤销测试；
  - 交互课件生成、强校验失败自动定向重试、重新生成、3D 校验、原地增量迭代、画布双向桥接与 Self-Healing 自动修复熔断测试；
  - 自主联网搜索、SSRF 防护与网页抓取测试；
  - 会话删除级联中止与多用户数据隔离测试。
- **沿用并更新路径的既有纯单元测试**：
  - 模型工厂与运行时目录解析单测（内置目录命中、DeepSeek 别名、回退元数据、自定义 Base URL）；
  - 交互课件 HTML 强校验器单测；
  - 提示词模板渲染与教学契约单测。
- **新增 Agent 子系统轻量纯单元测试**：
  - **工具装配与契约单测**：验证 `createTutorTools` 按可选依赖正确条件挂载工具；验证每个工具声明了正确的原生 `executionMode`（调研工具 `'parallel'`、写工具 `'sequential'`）、`replay` 与非空进行中 `label`；验证典型工具的 `onUpdate` 进度上报与 `details` 结构化输出，且不向主对话回传完整 HTML。
  - **上下文工程单测**：验证历史回合投影过滤与格式转换；验证 `convertToLlm` 按需注入画布快照、已挂载实验摘要、里程碑、提取 URL、活教材大纲、划词/显式提及章节的全文，且不修改或污染原始历史消息。

### 3. 既有测试先例

可参考仓库中已有的模型工厂单测、HTML 校验器单测、提示词契约单测，以及基于 `AppDependencies.streamFnFactory` 与 `FakePiStream` 构建的私教 SSE、活教材与交互课件集成测试风格。

## Out of Scope

- 不修改任何对外 HTTP 路由、请求/响应 Zod 契约、SSE 事件类型（`TutorSsePayload`）或 Redis Stream `Last-Event-ID` 断线重放协议。
- 不修改 PostgreSQL 表结构，不新增数据库迁移。
- 不修改前端任何页面、状态管理或沙箱通信协议。
- 不更改提示词正文语义与教学行为规则（仅迁移文件位置与资产拷贝路径）。
- 不淘汰或重命名现有 7 个工具中的任何一个（包括既有 `generate_interactive_lab` 工具）。
- 不将工具参数 schema 从 `@earendil-works/pi-schema` 迁移至 Zod。
- 不引入额外的多 Agent 框架、工作流引擎或持久化任务队列消费者；知识图谱（Beta）仍保持与私教回合完全独立。

## Further Notes

- 重构必须严格遵守仓库既有架构不变量：直连透传不写 BFF、独立课件子调用绝不将完整 HTML 写入主对话历史、所有导出类型与非 UI 业务函数补齐符合规范的 TSDoc 注释。
- 实施拆分为 4 张独立可绿的垂直切片工单（`01` → `02` 与 `03` 可并行 → `04`），每张工单交付后均需通过类型检查、完整构建与全量测试。
