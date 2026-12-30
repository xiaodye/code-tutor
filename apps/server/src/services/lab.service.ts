import type {
  BridgeSnapshot,
  InteractiveLab,
  LlmStreamPort,
  ModelConfig,
} from '@code-tutor/shared';
import { runIndependentPiSubcall } from '../agent/pi-stream-adapter.js';
import { LabNotFoundError, type SessionRepository } from '../repositories/session.repository.js';

/** 交互课件单次生成流程允许的最大自动修复次数（默认值） */
export const MAX_AUTO_LAB_REPAIRS = 2;

const LAB_GENERATOR_SYSTEM_PROMPT = `你是 CodeTutor 交互式 CS 教学实验课件生成器。
请仅输出一份完整、可直接放入 iframe srcDoc 运行的单文件 HTML（包含内联 <style> 与 <script>）。
要求：
1. 严禁引用任何外部 CDN 资源；离线全局对象 window.katex、window.mermaid、window.Chart 与宿主主题 CSS 变量（--ct-bg, --ct-surface, --ct-text, --ct-accent, --ct-teal, --ct-border）已由沙箱自动注入。
2. 所有参数调节、步进或滑块变化请调用 window.TutorBridge?.syncState(snapshot, reason) 静默同步状态。
3. 在通关、连续答错或用户点击“这里卡住了”按钮时调用 window.TutorBridge?.emitMilestone(kind, summary, snapshot)。
4. 保持代码健壮，避免未定义变量或 DOM 空指针。仅输出 HTML 代码，不要附带多余解释文字。`;

/**
 * 从模型返回文本中提取纯净 HTML 源码（自动剥离 Markdown 代码围栏）。
 * @param raw 模型原始输出文本
 * @returns
 */
export function extractHtmlDocument(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:html)?\s*([\s\S]*?)```/i);
  return fenced?.[1]?.trim() ?? trimmed;
}

/** 创建独立交互课件生成与状态快照服务所需的依赖 */
export interface LabServiceDependencies {
  /** 会话与课件 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
  /** 可选最外层 LLM 测试接缝 */
  llm?: LlmStreamPort;
}

/**
 * 创建独立 `pi-ai` 交互课件生成与画布快照持久化服务。
 * @param deps 仓储与最外层 LLM 接缝
 * @returns
 */
export function createLabService(deps: LabServiceDependencies) {
  return {
    /**
     * 通过与主对话完全隔离的独立 `pi-ai` 子调用生成单文件交互课件并持久化到 PostgreSQL。
     * @param input 课件生成请求上下文与教学目标
     * @returns
     */
    async generateLab(input: {
      sessionId: string;
      turnId?: string | null;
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
        timeoutMs: 30_000,
      });

      const html = extractHtmlDocument(subcall.text);
      if (!html || html.length < 16) {
        throw new Error('独立课件子调用未返回有效的 HTML 源码');
      }

      return deps.sessionRepo.createLab({
        sessionId: input.sessionId,
        turnId: input.turnId ?? null,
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
  };
}

/** 交互课件服务实例类型 */
export type LabService = ReturnType<typeof createLabService>;
