# 02: 安全 iframe 沙箱、离线资产注入与 window.TutorBridge 双通道协议

**What to build:** 用户在右侧「交互课件」舞台中可以安全运行单文件交互式 HTML/Canvas/SVG 课件：沙箱仅在客户端挂载且与宿主严格隔离，即使断网也能正常渲染数学公式（KaTeX）、流程图（Mermaid）与图表（Chart.js），并随宿主明暗主题实时换肤。课件内通过标准化的 `window.TutorBridge` 双向协议与宿主通信——高频调参/拖拽只做防抖静默快照记录、绝不刷屏打扰；关键里程碑事件（如完成实验、连续答错或点击求助）则向宿主对话流推送结构化反馈。

**Blocked by:** 01: 全栈骨架 Tracer Bullet

**Status:** ready-for-agent

- [ ] 交互课件沙箱严格以 Client-Only 方式在受限 `iframe` 权限下运行，不会触发 SSR Hydration 错误，也无法直接访问宿主 DOM 或敏感存储
- [ ] 沙箱包装层自动注入本地静态打包的 KaTeX、Mermaid、Chart.js 资产与宿主 CSS 主题变量，在拦截外网请求环境下仍能正常渲染公式与图表，切换宿主明暗主题时沙箱内视觉同步更新
- [ ] `window.TutorBridge` 跨源通信在共享契约包中定义严格 Zod 校验并校验消息来源与版本，非法消息被静默丢弃
- [ ] 连续高频触发 `syncState` 时，宿主端防抖聚合为最新画布状态快照，不触发任何对话请求或刷屏提示
- [ ] 触发 `emitMilestone` 时，宿主接收结构化里程碑事件并在免 API Key 模式下于左侧对话流给出清晰的本地模拟点拨反馈
- [ ] 通过前端浏览器端到端测试覆盖离线渲染、明暗主题同步、`syncState` 防抖与 `emitMilestone` 触发行为
