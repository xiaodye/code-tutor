import type {
  BridgeSnapshot,
  HealLabInput,
  HealLabResult,
  InteractiveLab,
  LlmStreamPort,
  ModelConfig,
  TutorSsePayload,
} from '@code-tutor/shared';
import { runIndependentPiSubcall } from '../agent/pi-stream-adapter.js';
import { LabNotFoundError, type SessionRepository } from '../repositories/session.repository.js';

/** 交互课件单次生成流程允许的最大自动修复次数（硬性熔断上限） */
export const MAX_AUTO_LAB_REPAIRS = 2;

const LAB_GENERATOR_SYSTEM_PROMPT = `你是 CodeTutor 全学科交互实验课件生成器（覆盖编程/CS、数学、物理、化学、生物、金融/经济与人文社科）。
请仅输出一份完整、可直接放入 iframe srcDoc 运行的单文件 HTML（包含内联 <style> 与 <script>）。
要求：
1. 严禁引用任何外部 CDN 资源；离线全局对象 window.katex、window.mermaid、window.Chart 与宿主主题 CSS 变量（--ct-bg, --ct-surface, --ct-text, --ct-accent, --ct-teal, --ct-border）已由沙箱自动注入。
2. 按教学目标选择最贴切的交互形态：模拟器、动态图表、原理机制演示、时间线/因果推演或交互随堂测验。
3. 所有参数调节、步进或滑块变化请调用 window.TutorBridge?.syncState(snapshot, reason) 静默同步状态。
4. 在通关、连续答错或用户点击“这里卡住了”按钮时调用 window.TutorBridge?.emitMilestone(kind, summary, snapshot)。
5. 讲解算法步骤、状态机流转或运行时调度机制时，按需在可视化画布旁内置精简的伪代码或核心代码面板，并随单步推演同步高亮当前执行行，帮助学习者将动画直觉与代码逻辑一一对应。
6. 保持代码健壮，避免未定义变量或 DOM 空指针。仅输出 HTML 代码，不要附带多余解释文字。`;

const LAB_HEALER_SYSTEM_PROMPT = `你是 CodeTutor 交互课件 Self-Healing 修复专家。
你会收到一份课件原始教学需求、当前存在运行时错误的完整 HTML 源码，以及浏览器沙箱捕获的异常消息与堆栈。
请直接修复根因，并仅输出修复后的完整单文件 HTML（保持原有交互设计与 window.TutorBridge 集成），不要输出额外解释。`;

/**
 * 从模型返回文本中提取纯净 HTML 源码（自动剥离 Markdown 代码围栏）。
 * @param raw 模型原始输出文本
 * @returns
 */
export function extractHtmlDocument(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:html)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  return candidate;
}

/** 创建独立课件生成与 Self-Healing 自修复服务所需的依赖 */
export interface LabServiceDependencies {
  /** 会话与课件 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
  /** 可选最外层 LLM 测试接缝 */
  llm?: LlmStreamPort;
  /** 单次自修复超时上限（毫秒，默认 25000） */
  healTimeoutMs?: number;
}

/**
 * 创建独立 `pi-ai` 交互课件生成与 Self-Healing 自动修复服务。
 * @param deps 仓储、最外层 LLM 接缝与超时配置
 * @returns
 */
export function createLabService(deps: LabServiceDependencies) {
  const healTimeoutMs = deps.healTimeoutMs ?? 25_000;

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
        version: 1,
        maxRepairs: MAX_AUTO_LAB_REPAIRS,
      });
    },

    /**
     * 在后台通过独立 `pi-ai` 子调用生成单文件 HTML，并更新已创建的占位课件记录为就绪态。
     * @param labId 占位课件 UUID
     * @param input 生成需求、模型配置与可级联中止的 AbortSignal
     * @returns
     */
    async populateLabPlaceholder(
      labId: string,
      input: {
        title: string;
        objective: string;
        prompt: string;
        modelConfig: ModelConfig;
        signal?: AbortSignal;
      },
    ): Promise<InteractiveLab> {
      try {
        const subcall = await runIndependentPiSubcall({
          llm: deps.llm,
          modelConfig: input.modelConfig,
          purpose: 'lab_generate',
          systemPrompt: LAB_GENERATOR_SYSTEM_PROMPT,
          prompt: [
            `课件标题：${input.title}`,
            `教学目标：${input.objective}`,
            `交互与可视化要求：${input.prompt}`,
          ].join('\n'),
          signal: input.signal,
          timeoutMs: Math.max(healTimeoutMs, 30_000),
        });

        const html = extractHtmlDocument(subcall.text);
        if (!html || html.length < 16) {
          throw new Error('独立课件子调用未返回有效的 HTML 源码');
        }

        return await deps.sessionRepo.updateLab(labId, {
          html,
          status: 'ready',
          lastError: null,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        await deps.sessionRepo
          .updateLab(labId, { status: 'failed', lastError: reason })
          .catch(() => null);
        throw err;
      }
    },

    /**
     * 通过与主对话完全隔离的独立 `pi-ai` 子调用生成单文件交互课件并持久化到 PostgreSQL。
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
      const subcall = await runIndependentPiSubcall({
        llm: deps.llm,
        modelConfig: input.modelConfig,
        purpose: 'lab_generate',
        systemPrompt: LAB_GENERATOR_SYSTEM_PROMPT,
        prompt: [
          `课件标题：${input.title}`,
          `教学目标：${input.objective}`,
          `交互与可视化要求：${input.prompt}`,
        ].join('\n'),
        signal: input.signal,
        timeoutMs: Math.max(healTimeoutMs, 30_000),
      });

      const html = extractHtmlDocument(subcall.text);
      if (!html || html.length < 16) {
        throw new Error('独立课件子调用未返回有效的 HTML 源码');
      }

      return deps.sessionRepo.createLab({
        sessionId: input.sessionId,
        turnId: input.turnId ?? null,
        sectionId: input.sectionId ?? 'lab',
        title: input.title,
        objective: input.objective,
        prompt: input.prompt,
        html,
        maxRepairs: MAX_AUTO_LAB_REPAIRS,
      });
    },

    /**
     * 按 ID 读取持久化交互课件详情。
     * @param labId 课件 UUID
     * @returns
     */
    async getLab(labId: string): Promise<InteractiveLab> {
      const lab = await deps.sessionRepo.getLabById(labId);
      if (!lab) throw new LabNotFoundError(labId);
      return lab;
    },

    /**
     * 静默持久化前端通过 `TutorBridge.syncState` 防抖上报的最新画布状态快照。
     * @param labId 课件 UUID
     * @param snapshot 最新画布快照对象
     * @returns
     */
    async syncSnapshot(labId: string, snapshot: BridgeSnapshot): Promise<InteractiveLab> {
      return deps.sessionRepo.updateLab(labId, { snapshot });
    },

    /**
     * 执行交互课件 Self-Healing 自动修复（含 2 次自动修复硬熔断上限与单次超时控制）。
     * @param labId 目标课件 UUID
     * @param input 运行时报错信息、堆栈与模型配置
     * @param emit 可选进度事件回调（用于通过 SSE 实时推送修复进度与热替换 HTML）
     * @param signal 可选外部中止信号
     * @returns
     */
    async healLab(
      labId: string,
      input: HealLabInput,
      emit?: (payload: TutorSsePayload) => Promise<void> | void,
      signal?: AbortSignal,
    ): Promise<HealLabResult> {
      const lab = await deps.sessionRepo.getLabById(labId);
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
        const subcall = await runIndependentPiSubcall({
          llm: deps.llm,
          modelConfig: input.modelConfig,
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
          signal,
          timeoutMs: healTimeoutMs,
        });

        const fixedHtml = extractHtmlDocument(subcall.text);
        if (!fixedHtml || fixedHtml.length < 16) {
          throw new Error('修复子调用未返回有效的 HTML 文档');
        }

        const healedLab = await deps.sessionRepo.updateLab(labId, {
          html: fixedHtml,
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
