# 01: 沙箱离线 Three.js 运行时按需注入与 WebGL 优雅降级闭环

**What to build:** 为 WarmTutor 安全交互沙箱建立离线 3D 渲染底座与环境级降级防线。学习者打开任意引用 `window.THREE` 的 3D 交互式课件时，沙箱自动按需加载本地离线打包的单文件精简 Three.js 运行时（包含 Three.js 核心、`OrbitControls` 轨道相机控制、`CSS2DRenderer` 与 `CSS2DObject` 三维空间 DOM 标注），无需外部 CDN 即可流畅渲染并交互；打开普通 2D 课件时完全不加载 3D 脚本，保持零解析开销。同时，沙箱 `TutorBridge` 向课件暴露同步的 WebGL 能力检测接口 `supportsWebGL()`，确保在禁用硬件加速或 WebGL 不可用的环境中，3D 课件可以就地呈现风格统一的友好降级提示卡片，而不会误触发 Self-Healing 自动修复消耗 Token；真正的 JS 运行时逻辑错误仍照常触发自修复闭环。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 前端离线依赖同步流程自动构建并产出单文件压缩经典脚本至本地 `/vendor/three/`，加载后在全局挂载可扩展对象 `window.THREE`，完整提供 Three.js 核心及 `THREE.OrbitControls`、`THREE.CSS2DRenderer`、`THREE.CSS2DObject`
- [ ] 前端开发、预览与生产静态资源服务确保 `/vendor/three/*` 允许 opaque-origin 沙箱 `iframe` 跨域加载，且离线同步步骤自动挂接在开发、构建与 E2E 测试前置命令中
- [ ] 安全沙箱 `srcDoc` 构建层根据课件源码是否引用 `THREE` 自动按需注入离线 Three.js 脚本：引用 `THREE` 的 3D 课件自动注入并就绪；未引用 `THREE` 的普通 2D 课件不注入该脚本且不产生对应静态资源请求
- [ ] `window.TutorBridge` 新增只读方法 `supportsWebGL()`，安全探测浏览器 `webgl2` / `webgl` 上下文可用性并及时释放探测上下文，绝不因探测本身抛出未捕获异常
- [ ] 新增前端 Playwright E2E 测试覆盖以下端到端行为：3D 测试课件成功渲染 WebGL 画布、支持 `OrbitControls` 与 `CSS2DObject` 标注并同步明暗主题；普通 2D 课件确认 `window.THREE` 未注入且无 `/vendor/three/` 请求；模拟 WebGL 不可用时 `supportsWebGL()` 返回 `false`、展示友好降级卡片且零触发 Self-Healing 修复接口调用，而普通脚本逻辑报错仍正常触发自修复
