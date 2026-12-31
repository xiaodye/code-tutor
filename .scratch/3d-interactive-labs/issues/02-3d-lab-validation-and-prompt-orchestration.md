# 02: 3D 课件静态校验加固与双层提示词编排升级

**What to build:** 打通私教对话到独立交互课件子调用的 3D 生成、增量迭代与自修复全链路，使学习者在询问地球自转公转、空间几何、分子构型或三维物理现象时，私教能够克制且稳定地产出高质量离线 3D 交互课件，同时在算法、金融等适合 2D 的场景中继续坚持清晰高效的 2D 表达，并支持在对话中随时要求原地 2D↔3D 升级迭代。后端 HTML 强校验同步加固，提前拦截模型误写的外部 ESM 静态与动态 `import` 链接，并在自动定向重试中明确引导改用沙箱离线按需注入的 `window.THREE`。

**Blocked by:** 01: 沙箱离线 Three.js 运行时按需注入与 WebGL 优雅降级闭环

**Status:** ready-for-agent

- [ ] 交互式课件 HTML 强校验器新增对内联 `<script>` 中外部 ESM 静态导入（`import ... from "http(s)://..."` / `"//..."`）与动态导入（`import("http(s)://...")` / `"//..."`）的拦截；外链拦截错误提示明确列出 `window.THREE`（含 `OrbitControls`、`CSS2DRenderer`、`CSS2DObject`）已由沙箱离线按需注入，且不误伤合法经典内联脚本的 `node:vm` 编译期语法预检
- [ ] 主私教 Agent 系统提示词与活教材/课件工具说明升级，不修改数据库结构与工具参数 Schema，明确引导在涉及三维空间、立体结构或天体运动等主题时于课件需求中描述三维观察视角与空间参数，同时保持「独立子调用仅回传精简元数据、绝不将完整 HTML 写入主对话」的架构不变量
- [ ] 首次生成、原地增量修改与 Self-Healing 自修复三条独立课件子调用的系统提示词统一升级，完整约定：2D 优先 / 空间问题上 3D 的选型原则、`window.THREE` 离线经典脚本用法、程序化 `CanvasTexture`（禁外链贴图与模型）、分场景双轨明暗主题规范（外围 UI 与标注严格跟随 `--ct-*`，普通 3D 视口同步明暗，仅天文/暗室光学类 3D 视口允许保留克制深空底色）、工程稳定性要求（`ResizeObserver`、`devicePixelRatio` 上限 2、`OrbitControls` 与重置视角、`syncState` 仅报教学参数不刷 60fps 相机帧）及 `TutorBridge.supportsWebGL()` / `webglcontextlost` 友好降级规范
- [ ] 保持「兜底不拦截」校验边界：合法 3D 课件（含天文深空视口底色与几何材质配色）直接通过强校验，不因 CSS/材质色值触发误拦截
- [ ] 补齐后端 Vitest 集成测试（基于真实 PostgreSQL、Redis 与最外层 Fake LLM Stream 接缝），验证：含外链 ESM `import` 的 3D 输出被拦截并携带 `window.THREE` 提示完成 1 次自动定向重试后就绪；三条独立课件链路均注入 3D 与双轨主题规范且合法 Three.js 课件完整跑通生成、原地迭代与自修复闭环
