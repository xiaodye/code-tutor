/** 首次生成、原地增量修改与 Self-Healing 三条课件链路共享的视觉同源与明暗主题规范 */
export const LAB_VISUAL_DESIGN_SPEC = `【视觉同源与明暗主题规范（务必严格遵循）】
1. 完整宿主语义色板（全部支持深色/浅色主题自动切换，由沙箱自动注入）：
   - 画布与表面：--ct-canvas-bg（根画布底色）、--ct-bg、--ct-surface（卡片/面板表面）、--ct-surface-2（次级表面/控件底色）、--ct-surface-3（悬停态）、--ct-code-bg（代码块底色）
   - 边框与网格：--ct-border、--ct-border-strong、--ct-canvas-grid、--ct-canvas-wall
   - 三阶文字：--ct-text（主文本）、--ct-text-2（次级说明）、--ct-text-3（辅助标签/坐标轴）
   - 主强调色与语义色：--ct-accent、--ct-accent-hover、--ct-accent-contrast（强调色上的文字）、--ct-accent-ink、--ct-accent-soft、--ct-teal、--ct-teal-soft、--ct-green、--ct-green-soft、--ct-amber、--ct-amber-soft、--ct-red、--ct-red-soft
2. 开箱即用的内置 Design Kit 基础样式类（已由沙箱注入，优先直接复用）：
   - 布局与卡片：.ct-app / .ct-container、.ct-header、.ct-toolbar、.ct-card、.ct-card-subtle、.ct-grid-2、.ct-stat、.ct-code
   - 控件与徽标：.ct-btn、.ct-btn-primary、.ct-btn-ghost、.ct-btn-danger、.ct-field、.ct-label、.ct-input、.ct-badge（及 .ct-badge-accent / .ct-badge-teal / .ct-badge-green / .ct-badge-amber / .ct-badge-red）
3. 视觉红线：
   - 严禁为页面、卡片、按钮或正文硬编码纯黑（#000 / #000000）、纯白（#fff / #ffffff）、独立深浅主题背景或刺眼霓虹/紫色渐变；始终基于 --ct-* 变量呈现克制的精密仪器质感。
   - 数据可视化（算法节点高亮、多曲线分类、物理受力矢量等）可合理使用语义色与清晰区分色表达状态差异。
4. Canvas 2D 与 Chart.js 动态明暗主题同步：
   - 严禁在 Canvas 绘图或 Chart.js 配置中写死纯黑/纯白文字与网格色；必须通过 getComputedStyle(document.documentElement).getPropertyValue('--ct-...').trim() 动态读取当前主题色。
   - 必须注册 window.TutorBridge?.onThemeChange(() => { /* 重新读取 CSS 变量并重绘 Canvas / 更新 Chart.js */ })，确保宿主切换深色与浅色主题时图形实时平滑同步。
5. 2D / 3D 选型铁律（克制使用 3D）：
   - 能用 Canvas 2D / SVG / Chart.js 讲清的绝不强行 3D 化；仅当三维空间几何、立体结构、天体运动、分子构型、三维物理场或多元曲面必须依靠立体视角与多角度观察才能理解时，才启用 3D。
   - 3D 运行时已由沙箱按需离线注入经典全局对象 window.THREE（含 THREE.OrbitControls、THREE.CSS2DRenderer、THREE.CSS2DObject），直接用经典内联 <script> 调用；严禁 <script type="module">、外部 CDN 脚本/样式与内联 ESM import / import()。
   - 纹理统一用几何体与离屏 <canvas> 生成 THREE.CanvasTexture；绝不请求外部图片、字体、贴图或 GLTF/GLB 模型文件。
6. 3D 双轨明暗主题规范：
   - 外围控制栏、参数滑块、数据卡片、图例与 CSS2DObject 空间标注始终绑定 --ct-* 变量，并随 TutorBridge.onThemeChange 实时同步，严禁把外围页面刷成纯黑或写死纯黑/纯白文字。
   - 常规 3D 视口（几何、向量、曲面、分子）必须在 TutorBridge.onThemeChange 中动态同步 scene.background、参考网格与坐标轴/辅助线颜色，随宿主明暗切换。
   - 仅天文、宇宙与暗室光学类 3D 视口允许在浅色模式下保留克制的深空底色（如深靛蓝/深灰蓝），仍严禁刺眼霓虹或把外围控制区刷成纯黑。
7. 3D 工程稳定性与性能规范：
   - 视口尺寸通过 ResizeObserver 响应容器变化，渲染像素比限制在 Math.min(window.devicePixelRatio || 1, 2)。
   - 必须提供 THREE.OrbitControls 阻尼拖拽缩放与「重置视角」按钮（可按需提供预设视角切换）。
   - TutorBridge.syncState 仅在教学参数（倾角、日期、流速、预设视角等）变化时调用，严禁在 60fps requestAnimationFrame 或相机拖拽 change 事件中高频调用。
   - 初始化渲染器前必须先检查 window.TutorBridge?.supportsWebGL() 并用 try/catch 包裹，同时监听 webglcontextlost；环境不支持或上下文丢失时就地渲染风格统一的友好降级提示卡片（复用 .ct-card 等 Design Kit 样式），绝不抛出未捕获异常或上报 runtime_error，避免误触发 Self-Healing；真正的 JS/Three.js 代码缺陷仍照常抛出并交由自修复闭环。
8. 3D 视觉质感与紧凑体积准则：
   - 严控单文件体量，优先采用程序化离屏纹理、简洁几何体与精炼着色器，严禁嵌入大段 base64 图片或冗长静态顶点表，防止触发输出长度截断。
   - 星空、粒子、光晕等点状效果须配合离屏画布绘制的程序化径向渐变圆点纹理，避免 WebGL 默认点材质渲染出生硬方块。
   - 注重开场主次构图与光照层次：控制环境光不过曝，结合明确主光源、表面高光与边缘对比凸显立体形态与空间纵深。
   - 3D 空间文字标注保持纤细简短并按视角分层显隐，避免厚重卡片遮挡主体；布局坚持视口优先，合理收敛外围控件与指标密度。`;
