# 04: 免 API Key 精品 Demo 扩展（Raft 选主脑裂模拟器 + JS Event Loop 调度台）

**What to build:** 在免 Key 演示模式中补齐其余两套镇场子 CS 交互课件，覆盖分布式系统与前端运行时底层：「Raft 选主与网络分区模拟器」允许用户手动击杀 Leader、制造网络分区（脑裂）、调整心跳/选举超时并直观观察任期与投票流转；「JS Event Loop 宏微任务调度台」提供多组典型异步代码片段，支持单步观察 Call Stack、Microtask Queue 与 Macrotask Queue 变化并内置输出顺序预测自测。

**Blocked by:** 03: 免 API Key 精品 Demo 框架与首例（Dijkstra / A* 寻路步进实验）

**Status:** ready-for-agent

- [ ] 用户可在演示列表中自由切换「Dijkstra/A*」「Raft 选主与脑裂模拟」「JS Event Loop 调度台」三套精品课件，切换顺畅无状态串扰
- [ ] Raft 模拟器支持启动/暂停节点心跳、手动 Kill/恢复节点、一键制造与恢复网络分区、调节选举超时参数，并清晰呈现 Follower/Candidate/Leader 状态、Term 编号与投票消息动画
- [ ] JS Event Loop 调度台提供至少 3 组递进难度的异步代码样例，支持单步推演调用栈/微任务/宏任务队列，并包含“预测输出顺序”交互自测，连续答错或点击求助时触发 `TutorBridge.emitMilestone`
- [ ] 两套课件均零外部 CDN 依赖、适配深浅主题、并通过 `TutorBridge.syncState` 同步最新实验状态
- [ ] 浏览器端到端测试验证三套免 Key Demo 均可正常切换、交互且无运行时脚本错误
