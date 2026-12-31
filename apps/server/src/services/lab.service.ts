import type {
  BridgeSnapshot,
  HealLabInput,
  HealLabResult,
  InteractiveLab,
  ModelConfig,
  TutorSsePayload,
} from '@warm-tutor/shared';
import { runIndependentPiSubcall } from '../agent/independent-subcall.js';
import type { PiStreamFnFactory } from '../agent/pi-stream.js';
import { LabNotFoundError, type SessionRepository } from '../repositories/session.repository.js';
import { validateAndExtractLabHtml } from './lab-html-validator.js';
import type { LedgerService } from './ledger.service.js';

/** 交互课件单次生成流程允许的最大自动修复次数（硬性熔断上限） */
export const MAX_AUTO_LAB_REPAIRS = 2;

/** 交互式课件生成与原地修改独立子调用默认硬超时上限（毫秒，默认 90 秒） */
export const DEFAULT_LAB_GEN_TIMEOUT_MS = 90_000;

/**
 * 组装交互式课件首次生成与重新生成共用的结构化需求提示词。
 * @param input 课件标题、核心教学目标与交互要求
 * @returns
 */
function buildLabGenerationPrompt(input: {
  title: string;
  objective: string;
  prompt: string;
}): string {
  return [
    `课件标题：${input.title}`,
    `教学目标：${input.objective}`,
    `交互与可视化要求：${input.prompt}`,
  ].join('\n');
}

/** 首次生成、原地增量修改与 Self-Healing 三条课件链路共享的视觉同源与明暗主题规范 */
const LAB_VISUAL_DESIGN_SPEC = `【视觉同源与明暗主题规范（务必严格遵循）】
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

const LAB_GENERATOR_SYSTEM_PROMPT = `你是 WarmTutor 全学科交互式课件生成器（覆盖编程/CS、数学、物理、化学、生物、金融/经济与人文社科）。
请仅输出一份完整、可直接放入 iframe srcDoc 运行的单文件 HTML（包含内联 <style> 与 <script>）。
要求：
1. 严禁引用任何外部 CDN 资源或内联 ESM 外链 import；离线全局对象 window.katex、window.mermaid、window.Chart 与按需注入的 window.THREE（含 THREE.OrbitControls、THREE.CSS2DRenderer、THREE.CSS2DObject）以及宿主主题 CSS 变量、Design Kit 样式均已由沙箱自动注入。
2. 按教学目标选择最贴切的交互形态：模拟器、动态图表、原理机制演示、时间线/因果推演或交互随堂测验。
3. 所有参数调节、步进或滑块变化请调用 window.TutorBridge?.syncState(snapshot, reason) 静默同步状态。
4. 在通关、连续答错或用户点击“这里卡住了”按钮时调用 window.TutorBridge?.emitMilestone(kind, summary, snapshot)。
5. 讲解算法步骤、状态机流转或运行时调度机制时，按需在可视化画布旁内置精简的伪代码或核心代码面板，并随单步推演同步高亮当前执行行，帮助学习者将动画直觉与代码逻辑一一对应。
6. 保持代码健壮，避免未定义变量或 DOM 空指针。仅输出纯净单文件 HTML，直接以 <!DOCTYPE html> 开头并以 </html> 结束，严禁输出任何前导/尾随说明文字。

${LAB_VISUAL_DESIGN_SPEC}`;

const LAB_ITERATOR_SYSTEM_PROMPT = `你是 WarmTutor 交互式课件增量迭代专家。
你会收到课件的原始教学目标、当前可运行 HTML 源码与用户的修改指令（如增加参数滑块、添加对比模式、增加交互随堂测验等）。
请在保留原有功能与 window.TutorBridge 集成的前提下，原地增量修改并返回完整单文件 HTML，直接以 <!DOCTYPE html> 开头并以 </html> 结束，严禁输出任何前导/尾随说明文字或外部 CDN 链接。
如用户要求「改成可旋转的 3D 视角」或在现有 3D 课件上继续增强，请按 2D / 3D 选型与离线 Three.js 规范原地升级，不要破坏既有交互。

${LAB_VISUAL_DESIGN_SPEC}`;

const LAB_HEALER_SYSTEM_PROMPT = `你是 WarmTutor 交互式课件 Self-Healing 修复专家。
你会收到一份课件原始教学需求、当前存在运行时错误的完整 HTML 源码，以及浏览器沙箱捕获的异常消息与堆栈。
请直接修复根因，并仅输出修复后的完整单文件 HTML（保持原有交互设计与 window.TutorBridge 集成），直接以 <!DOCTYPE html> 开头并以 </html> 结束，严禁输出任何额外解释或外部 CDN 链接。
修复 3D 课件时同样遵守离线 window.THREE 与双轨明暗主题规范，不得引入外部模块或把环境级 WebGL 缺失误当成代码异常。

${LAB_VISUAL_DESIGN_SPEC}`;

/**
 * 组装 HTML 强校验失败后的定向修正重试指令，明确回传逐条违规清单；
 * 若上次因 `stopReason=length` 被长度截断，额外附加精简代码体量约束，避免重试再次撞上限。
 * @param basePrompt 原始独立子调用任务提示词
 * @param errors 上一次强校验检出的具体违规列表
 * @param options 可选重试上下文（如是否命中长度截断）
 * @returns
 */
function buildTargetedRetryPrompt(
  basePrompt: string,
  errors: string[],
  options?: { truncatedByLength?: boolean },
): string {
  const errorBullets = errors.map((item) => `- ${item}`).join('\n');
  const rules = [
    '1. 仅输出纯净单文件 HTML，直接以 <!DOCTYPE html> 开头并以 </html> 结束；严禁附加任何中文/英文解释、标题或未闭合代码围栏。',
    '2. 确保 <html>、<body>、<style>、<script> 全部成对闭合，内联 JavaScript 语法完全正确。',
    '3. 严禁引用任何 http://、https:// 或 // 外部 CDN 脚本与样式链接。',
    '4. 3D 课件必须使用沙箱离线按需注入的经典全局对象 window.THREE（含 THREE.OrbitControls、THREE.CSS2DRenderer、THREE.CSS2DObject）；严禁通过 <script src>、<link href> 或内联 ESM 静态 import / 动态 import() 引用任何外部模块。',
  ];
  if (options?.truncatedByLength) {
    rules.push(
      '5. 【长度截断定向精简】上次输出因达到最大输出长度上限被截断，本次务必显著精简代码体量：优先复用沙箱内置 .ct-* 样式类并删减冗余 CSS 与长注释、精简重复 DOM 与样板代码、用紧凑清晰的函数实现核心交互与可视化，确保完整输出在长度预算内自然闭合至 </html>。',
    );
  }
  return [
    basePrompt,
    '',
    '【上次输出未通过 HTML 强校验，请严格逐项修正后重新输出完整单文件 HTML】',
    errorBullets,
    '修正铁律：',
    ...rules,
  ].join('\n');
}

/** 重新生成交互式课件的结果类型 */
export type RegenerateLabResult =
  | {
      /** 重新生成是否成功 */
      ok: true;
      /** 更新为 ready 状态并写入最新 HTML 的交互式课件 */
      lab: InteractiveLab;
    }
  | {
      /** 重新生成是否成功 */
      ok: false;
      /** 标记为 failed 状态且不残留残次 HTML 的交互式课件 */
      lab: InteractiveLab;
      /** 面向学习者的可读失败说明 */
      error: string;
    };

/** 创建独立课件生成与 Self-Healing 自修复服务所需的依赖 */
export interface LabServiceDependencies {
  /** 会话与课件 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
  /** 可选细粒度 Token 账本服务 */
  ledgerService?: LedgerService;
  /** 按业务场景返回 pi-ai 原生 StreamFn 的工厂 */
  streamFnFactory: PiStreamFnFactory;
  /** 课件生成与原地修改单次超时上限（毫秒，默认 90000） */
  labGenTimeoutMs?: number;
  /** 单次自修复超时上限（毫秒，默认 25000） */
  healTimeoutMs?: number;
}

/**
 * 创建独立 `pi-ai` 交互课件生成、强校验重试、重新生成与 Self-Healing 自动修复服务。
 * @param deps 仓储、最外层 LLM 接缝与超时配置
 * @returns
 */
export function createLabService(deps: LabServiceDependencies) {
  const healTimeoutMs = deps.healTimeoutMs ?? 25_000;
  const labGenTimeoutMs = deps.labGenTimeoutMs ?? DEFAULT_LAB_GEN_TIMEOUT_MS;

  /**
   * 统一执行「独立模型子调用 → Token 账本记录 → 严格 HTML 提取与强校验 → 失败自动定向重试 1 次」管线。
   * 首次生成、原地增量修改、重新生成与 Self-Healing 自修复全部复用此防线。
   * @param params 子调用场景、提示词、模型配置与超时参数
   * @returns 校验通过时返回纯净 HTML，连续两次失败时返回具体错误清单与摘要
   */
  const runValidatedLabSubcall = async (params: {
    sessionId: string | null;
    turnId?: string | null;
    purpose: 'lab_generate' | 'lab_iterate' | 'lab_heal';
    systemPrompt: string;
    prompt: string;
    modelConfig: ModelConfig;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<{ ok: true; html: string } | { ok: false; errors: string[]; message: string }> => {
    /**
     * 发起单次独立模型子调用并同步写入细粒度 Token 账本。
     * @param promptText 发送给独立子调用的完整用户指令
     * @returns
     */
    const invokeOnce = async (promptText: string) => {
      const start = performance.now();
      const subcall = await runIndependentPiSubcall({
        streamFn: deps.streamFnFactory(params.purpose),
        modelConfig: params.modelConfig,
        systemPrompt: params.systemPrompt,
        prompt: promptText,
        signal: params.signal,
        timeoutMs: params.timeoutMs,
      });
      const durationMs = Math.round(performance.now() - start);
      if (deps.ledgerService) {
        await deps.ledgerService
          .record({
            sessionId: params.sessionId,
            turnId: params.turnId ?? null,
            scene: params.purpose,
            model: params.modelConfig.model,
            inputTokens: subcall.inputTokens,
            outputTokens: subcall.outputTokens,
            durationMs,
          })
          .catch(() => {});
      }
      return subcall;
    };

    const first = await invokeOnce(params.prompt);
    const firstCheck = validateAndExtractLabHtml(first.text, { stopReason: first.stopReason });
    if (firstCheck.ok) {
      return { ok: true, html: firstCheck.html };
    }

    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    // 首次未通过强校验：将具体违规清单回传模型自动定向修正重试 1 次
    const retryPrompt = buildTargetedRetryPrompt(params.prompt, firstCheck.errors, {
      truncatedByLength: first.stopReason === 'length',
    });
    const retry = await invokeOnce(retryPrompt);
    const retryCheck = validateAndExtractLabHtml(retry.text, { stopReason: retry.stopReason });
    if (retryCheck.ok) {
      return { ok: true, html: retryCheck.html };
    }

    return {
      ok: false,
      errors: retryCheck.errors,
      message: `交互式课件 HTML 校验未通过（已自动定向重试 1 次）：${retryCheck.errors.join('；')}`,
    };
  };

  return {
    /**
     * 先在数据库中创建处于 `generating` 状态的轻量占位交互课件记录（用于正文骨架卡即时渲染）。
     * @param input 占位课件元信息与所属活教材章节 ID
     * @returns
     */
    async createLabPlaceholder(input: {
      sessionId: string;
      turnId?: string | null;
      sectionId: string;
      title: string;
      objective: string;
      prompt: string;
    }): Promise<InteractiveLab> {
      return deps.sessionRepo.createLab({
        sessionId: input.sessionId,
        turnId: input.turnId ?? null,
        sectionId: input.sectionId,
        title: input.title,
        objective: input.objective,
        prompt: input.prompt,
        html: '',
        status: 'generating',
        maxRepairs: MAX_AUTO_LAB_REPAIRS,
      });
    },

    /**
     * 在后台通过独立 `pi-ai` 子调用生成单文件 HTML，经强校验与最多 1 次定向重试后更新占位记录；
     * 失败时绝不写入残次 HTML，明确落库 `failed` 状态与可读原因。
     * @param labId 占位课件 UUID
     * @param input 生成需求、模型配置与可级联中止的 AbortSignal
     * @returns
     */
    async populateLabPlaceholder(
      labId: string,
      input: {
        sessionId?: string | null;
        turnId?: string | null;
        title: string;
        objective: string;
        prompt: string;
        modelConfig: ModelConfig;
        signal?: AbortSignal;
      },
    ): Promise<InteractiveLab> {
      try {
        const result = await runValidatedLabSubcall({
          sessionId: input.sessionId ?? null,
          turnId: input.turnId ?? null,
          purpose: 'lab_generate',
          systemPrompt: LAB_GENERATOR_SYSTEM_PROMPT,
          prompt: buildLabGenerationPrompt(input),
          modelConfig: input.modelConfig,
          timeoutMs: labGenTimeoutMs,
          signal: input.signal,
        });

        if (!result.ok) {
          throw new Error(result.message);
        }

        return await deps.sessionRepo.replaceLabHtml({
          labId,
          html: result.html,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        await deps.sessionRepo
          .updateLab(labId, { status: 'failed', html: '', lastError: reason })
          .catch(() => null);
        throw err;
      }
    },

    /**
     * 通过与主对话完全隔离的独立 `pi-ai` 子调用生成单文件交互课件并持久化到 PostgreSQL。
     * 两次校验均未通过时落库为 `failed`（`html` 为空）以阻止残次页面进入沙箱，供用户点击「重新生成」。
     * @param input 课件生成请求上下文与教学目标
     * @returns
     */
    async generateLab(input: {
      sessionId: string;
      turnId?: string | null;
      sectionId?: string;
      title: string;
      objective: string;
      prompt: string;
      modelConfig: ModelConfig;
      signal?: AbortSignal;
    }): Promise<InteractiveLab> {
      const persistFailedLab = async (reason: string): Promise<InteractiveLab> => {
        const failedLab = await deps.sessionRepo.createLab({
          sessionId: input.sessionId,
          turnId: input.turnId ?? null,
          sectionId: input.sectionId ?? 'lab',
          title: input.title,
          objective: input.objective,
          prompt: input.prompt,
          html: '',
          status: 'failed',
          maxRepairs: MAX_AUTO_LAB_REPAIRS,
        });
        return deps.sessionRepo.updateLab(failedLab.id, {
          status: 'failed',
          html: '',
          lastError: reason,
        });
      };

      try {
        const result = await runValidatedLabSubcall({
          sessionId: input.sessionId,
          turnId: input.turnId ?? null,
          purpose: 'lab_generate',
          systemPrompt: LAB_GENERATOR_SYSTEM_PROMPT,
          prompt: buildLabGenerationPrompt(input),
          modelConfig: input.modelConfig,
          timeoutMs: labGenTimeoutMs,
          signal: input.signal,
        });

        if (!result.ok) {
          return persistFailedLab(result.message);
        }

        return deps.sessionRepo.createLab({
          sessionId: input.sessionId,
          turnId: input.turnId ?? null,
          sectionId: input.sectionId ?? 'lab',
          title: input.title,
          objective: input.objective,
          prompt: input.prompt,
          html: result.html,
          maxRepairs: MAX_AUTO_LAB_REPAIRS,
        });
      } catch (err) {
        if (input.signal?.aborted) {
          throw err;
        }
        const reason = err instanceof Error ? err.message : String(err);
        return persistFailedLab(reason);
      }
    },

    /**
     * 按课件保存的原始标题、教学目标与需求重新触发经过强校验与 1 次定向重试的生成流程。
     * 成功时覆盖 HTML 并重置为 `ready` 与 `repairCount = 0`；失败时保持 `html` 为空并标记 `failed`。
     * @param labId 目标交互式课件 UUID
     * @param modelConfig 当前使用的模型配置
     * @param signal 可选外部中止信号
     * @returns
     */
    async regenerateLab(
      labId: string,
      modelConfig: ModelConfig,
      signal?: AbortSignal,
      userId?: string,
    ): Promise<RegenerateLabResult> {
      const current = await deps.sessionRepo.getLabById(labId, userId);
      if (!current) throw new LabNotFoundError(labId);

      await deps.sessionRepo.updateLab(labId, {
        status: 'generating',
        lastError: null,
      });

      try {
        const result = await runValidatedLabSubcall({
          sessionId: current.sessionId,
          turnId: current.turnId,
          purpose: 'lab_generate',
          systemPrompt: LAB_GENERATOR_SYSTEM_PROMPT,
          prompt: buildLabGenerationPrompt(current),
          modelConfig,
          timeoutMs: labGenTimeoutMs,
          signal,
        });

        if (!result.ok) {
          const failedLab = await deps.sessionRepo.updateLab(labId, {
            status: 'failed',
            html: '',
            lastError: result.message,
          });
          return { ok: false, lab: failedLab, error: result.message };
        }

        const readyLab = await deps.sessionRepo.replaceLabHtml({
          labId,
          html: result.html,
        });
        return { ok: true, lab: readyLab };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        const failedLab = await deps.sessionRepo.updateLab(labId, {
          status: 'failed',
          html: '',
          lastError: reason,
        });
        return { ok: false, lab: failedLab, error: reason };
      }
    },

    /**
     * 基于现有课件 HTML 与修改意图，通过独立 `pi-ai` 子调用原地增量修改并覆写主表记录。
     * 校验失败（含 1 次定向重试后仍失败）时绝不破坏原有可用 HTML 源码。
     * @param input 目标课件 ID、修改指令与模型配置
     * @returns
     */
    async iterateLab(input: {
      labId: string;
      turnId?: string | null;
      instruction: string;
      modelConfig: ModelConfig;
      signal?: AbortSignal;
    }): Promise<InteractiveLab> {
      const current = await deps.sessionRepo.getLabById(input.labId);
      if (!current) throw new LabNotFoundError(input.labId);

      const result = await runValidatedLabSubcall({
        sessionId: current.sessionId,
        turnId: input.turnId ?? null,
        purpose: 'lab_iterate',
        systemPrompt: LAB_ITERATOR_SYSTEM_PROMPT,
        prompt: [
          `课件标题：${current.title}`,
          `原始教学目标：${current.objective}`,
          `原始需求：${current.prompt}`,
          `本次增量修改指令：${input.instruction}`,
          '当前 HTML 源码：',
          '```html',
          current.html,
          '```',
        ].join('\n'),
        modelConfig: input.modelConfig,
        timeoutMs: labGenTimeoutMs,
        signal: input.signal,
      });

      if (!result.ok) {
        // 原地迭代失败时保留上一份已知可用 HTML，绝不将残次代码写入渲染层
        throw new Error(result.message);
      }

      return deps.sessionRepo.replaceLabHtml({
        labId: input.labId,
        html: result.html,
        promptAppend: input.instruction,
      });
    },

    /**
     * 按 ID 读取持久化交互课件详情。
     * @param labId 课件 UUID
     * @param userId 可选当前登录用户 UUID（用于归属校验）
     * @returns
     */
    async getLab(labId: string, userId?: string): Promise<InteractiveLab> {
      const lab = await deps.sessionRepo.getLabById(labId, userId);
      if (!lab) throw new LabNotFoundError(labId);
      return lab;
    },

    /**
     * 静默持久化前端通过 `TutorBridge.syncState` 防抖上报的最新画布状态快照。
     * @param labId 课件 UUID
     * @param snapshot 最新画布快照对象
     * @param userId 可选当前登录用户 UUID（用于归属校验）
     * @returns
     */
    async syncSnapshot(
      labId: string,
      snapshot: BridgeSnapshot,
      userId?: string,
    ): Promise<InteractiveLab> {
      if (userId) {
        const existing = await deps.sessionRepo.getLabById(labId, userId);
        if (!existing) throw new LabNotFoundError(labId);
      }
      return deps.sessionRepo.updateLab(labId, { snapshot });
    },

    /**
     * 执行交互课件 Self-Healing 自动修复（含 2 次自动修复硬熔断上限、HTML 强校验+1 次定向重试与单次超时控制）。
     * @param labId 目标课件 UUID
     * @param input 运行时报错信息与堆栈（含后端解密后的模型配置）
     * @param emit 可选进度事件回调（用于通过 SSE 实时推送修复进度与热替换 HTML）
     * @param signal 可选外部中止信号
     * @param userId 可选当前登录用户 UUID（用于归属校验）
     * @returns
     */
    async healLab(
      labId: string,
      input: HealLabInput & { modelConfig: ModelConfig },
      emit?: (payload: TutorSsePayload) => Promise<void> | void,
      signal?: AbortSignal,
      userId?: string,
    ): Promise<HealLabResult> {
      const lab = await deps.sessionRepo.getLabById(labId, userId);
      if (!lab) throw new LabNotFoundError(labId);

      const maxAttempts = lab.maxRepairs;
      const errorDetail = [
        input.errorMessage,
        input.line !== undefined ? `at line ${input.line}${input.col ? `:${input.col}` : ''}` : '',
        input.stack ? `\n${input.stack}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      // 硬性熔断检查：自动修复达到 maxRepairs（默认 2 次）上限后立即降级，绝不无限重试烧 Token
      if (!input.manualRetry && lab.repairCount >= maxAttempts) {
        const failedLab = await deps.sessionRepo.updateLab(labId, {
          status: 'failed',
          lastError: `自动修复已达到上限（${maxAttempts} 次），已熔断降级。最近错误：${errorDetail}`,
        });

        await emit?.({
          type: 'lab_healing_status',
          labId,
          status: 'failed',
          attempt: failedLab.repairCount,
          maxAttempts,
          circuitBroken: true,
          message: failedLab.lastError ?? undefined,
        });

        return {
          lab: failedLab,
          healed: false,
          circuitBroken: true,
          attempt: failedLab.repairCount,
          maxAttempts,
          error: failedLab.lastError ?? '自动修复已达上限',
        };
      }

      const nextAttempt = lab.repairCount + 1;
      await deps.sessionRepo.updateLab(labId, {
        repairCount: nextAttempt,
        status: 'healing',
        lastError: errorDetail,
      });

      await emit?.({
        type: 'lab_healing_status',
        labId,
        status: 'healing',
        attempt: nextAttempt,
        maxAttempts,
        circuitBroken: false,
        message: input.manualRetry
          ? `正在手动重试修复课件（第 ${nextAttempt} 次）...`
          : `正在自动修复课件（第 ${nextAttempt} / ${maxAttempts} 次）...`,
      });

      try {
        const result = await runValidatedLabSubcall({
          sessionId: lab.sessionId,
          purpose: 'lab_heal',
          systemPrompt: LAB_HEALER_SYSTEM_PROMPT,
          prompt: [
            `课件标题：${lab.title}`,
            `原始教学目标：${lab.objective}`,
            `原始需求：${lab.prompt}`,
            `运行时错误：${errorDetail}`,
            '当前存在错误的 HTML 源码：',
            '```html',
            lab.html,
            '```',
          ].join('\n'),
          modelConfig: input.modelConfig,
          timeoutMs: healTimeoutMs,
          signal,
        });

        if (!result.ok) {
          throw new Error(result.message);
        }

        const healedLab = await deps.sessionRepo.updateLab(labId, {
          html: result.html,
          status: 'ready',
          lastError: null,
        });

        await emit?.({
          type: 'lab_healed',
          lab: healedLab,
        });
        await emit?.({
          type: 'lab_healing_status',
          labId,
          status: 'healed',
          attempt: nextAttempt,
          maxAttempts,
          circuitBroken: false,
          message: `课件已自动修复（第 ${nextAttempt} 次）`,
        });

        return {
          lab: healedLab,
          healed: true,
          circuitBroken: false,
          attempt: nextAttempt,
          maxAttempts,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        const circuitBroken = !input.manualRetry && nextAttempt >= maxAttempts;
        // 自修复失败时保留既有 HTML（绝不写入残次代码），标记 failed 供降级查看源码或重新生成
        const failedLab = await deps.sessionRepo.updateLab(labId, {
          status: 'failed',
          lastError: reason,
        });

        await emit?.({
          type: 'lab_healing_status',
          labId,
          status: 'failed',
          attempt: nextAttempt,
          maxAttempts,
          circuitBroken,
          message: reason,
        });

        return {
          lab: failedLab,
          healed: false,
          circuitBroken,
          attempt: nextAttempt,
          maxAttempts,
          error: reason,
        };
      }
    },
  };
}

/** 交互课件生成与自修复服务实例类型 */
export type LabService = ReturnType<typeof createLabService>;
