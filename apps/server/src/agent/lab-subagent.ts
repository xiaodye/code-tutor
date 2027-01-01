import type { ModelConfig } from '@warm-tutor/shared';
import { validateAndExtractLabHtml } from './lab-html-validator.js';
import type { PiStreamFnFactory } from './model/runtime.js';
import { runPiAgent } from './model/run-agent.js';
import {
  LAB_GENERATOR_SYSTEM_PROMPT,
  LAB_HEALER_SYSTEM_PROMPT,
  LAB_ITERATOR_SYSTEM_PROMPT,
} from './prompts/index.js';

/** 交互式课件生成与原地修改独立子调用默认硬超时上限（毫秒，默认 90 秒） */
export const DEFAULT_LAB_GEN_TIMEOUT_MS = 90_000;

/** 交互式课件单次自修复独立子调用默认硬超时上限（毫秒，默认 25 秒） */
export const DEFAULT_LAB_HEAL_TIMEOUT_MS = 25_000;

/** 交互课件子 Agent 单次生成、迭代或修复管线的执行结果 */
export type LabSubagentResult =
  | {
      /** 生成与 HTML 强校验是否全部通过 */
      ok: true;
      /** 清洗后可直接写入沙箱的纯净单文件 HTML */
      html: string;
    }
  | {
      /** 生成与 HTML 强校验是否全部通过 */
      ok: false;
      /** 最终一次强校验检出的具体违规原因列表 */
      errors: string[];
      /** 面向调用方与学习者的可读失败摘要 */
      message: string;
    };

/** 创建交互课件独立子 Agent 管线所需的外部依赖与超时配置 */
export interface LabSubagentDependencies {
  /** 按业务场景返回 Pi 1.x 原生 StreamFn 的工厂 */
  streamFnFactory: PiStreamFnFactory;
  /** 课件生成与原地修改单次超时上限（毫秒，默认 90000） */
  labGenTimeoutMs?: number;
  /** 单次自修复超时上限（毫秒，默认 25000） */
  healTimeoutMs?: number;
}

/** 交互课件独立子调用共用的基础输入参数 */
export interface LabSubcallBaseInput {
  /** 课件标题 */
  title: string;
  /** 核心或原始教学目标 */
  objective: string;
  /** 交互参数与可视化需求说明 */
  prompt: string;
  /** 模型提供商、名称与解密后的 API Key */
  modelConfig: ModelConfig;
  /** 可选外部中止信号 */
  signal?: AbortSignal;
}

/** 交互课件首次生成或重新生成的子调用入参 */
export type GenerateLabHtmlInput = LabSubcallBaseInput;

/** 交互课件原地增量迭代的子调用入参 */
export interface IterateLabHtmlInput extends LabSubcallBaseInput {
  /** 本次原地增量修改指令 */
  instruction: string;
  /** 当前已持久化的可用单文件 HTML 源码 */
  currentHtml: string;
}

/** 交互课件 Self-Healing 自修复的子调用入参 */
export interface HealLabHtmlInput extends LabSubcallBaseInput {
  /** 汇总后的运行时错误消息与堆栈 */
  errorDetail: string;
  /** 当前存在运行时错误的单文件 HTML 源码 */
  currentHtml: string;
}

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

/**
 * 创建交互课件独立子 Agent 管线：
 * 统一封装首次生成/重新生成、原地增量迭代与 Self-Healing 自修复三条子调用路径，
 * 共用「独立 Pi Agent 执行 → HTML 强校验 → 失败携带违规清单定向重试 1 次」防线，隔离于主对话上下文。
 * @param deps 模型流工厂与单次子调用超时配置
 * @returns
 */
export function createLabSubagent(deps: LabSubagentDependencies) {
  const labGenTimeoutMs = deps.labGenTimeoutMs ?? DEFAULT_LAB_GEN_TIMEOUT_MS;
  const healTimeoutMs = deps.healTimeoutMs ?? DEFAULT_LAB_HEAL_TIMEOUT_MS;

  /**
   * 统一执行「独立模型子调用 → 严格 HTML 提取与强校验 → 失败自动定向重试 1 次」管线。
   * @param params 子调用场景、系统提示词、任务指令、模型配置与超时参数
   * @returns 校验通过时返回纯净 HTML，连续两次失败时返回具体错误清单与摘要
   */
  const runValidatedLabSubcall = async (params: {
    purpose: 'lab_generate' | 'lab_iterate' | 'lab_heal';
    systemPrompt: string;
    prompt: string;
    modelConfig: ModelConfig;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<LabSubagentResult> => {
    /**
     * 在无工具、无历史的独立 Agent 中生成一份候选课件。
     * @param promptText 本次任务消息
     * @returns 候选 HTML 与模型停止原因
     */
    const invokeOnce = async (promptText: string) => {
      const { reply, errorMessage } = await runPiAgent({
        scene: params.purpose,
        streamFnFactory: deps.streamFnFactory,
        modelConfig: params.modelConfig,
        initialState: { systemPrompt: params.systemPrompt, tools: [] },
        singleTurn: true,
        prompt: promptText,
        signal: params.signal,
        timeoutMs: params.timeoutMs,
      });
      params.signal?.throwIfAborted();
      if (reply?.stopReason === 'aborted') throw new DOMException('Aborted', 'AbortError');
      if (!reply || reply.stopReason === 'error') {
        throw new Error(reply?.errorMessage || errorMessage || '独立课件 Agent 执行失败');
      }
      const text = reply.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('');
      return { text, stopReason: reply.stopReason };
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
     * 通过独立子调用生成单文件交互式课件 HTML（含强校验与失败 1 次定向重试）。
     * @param input 课件标题、教学目标、交互需求与模型配置
     * @returns
     */
    generateHtml(input: GenerateLabHtmlInput): Promise<LabSubagentResult> {
      return runValidatedLabSubcall({
        purpose: 'lab_generate',
        systemPrompt: LAB_GENERATOR_SYSTEM_PROMPT,
        prompt: buildLabGenerationPrompt(input),
        modelConfig: input.modelConfig,
        timeoutMs: labGenTimeoutMs,
        signal: input.signal,
      });
    },

    /**
     * 基于现有课件 HTML 与增量修改指令，通过独立子调用原地迭代单文件 HTML（含强校验与 1 次定向重试）。
     * @param input 当前课件元信息、源码、修改指令与模型配置
     * @returns
     */
    iterateHtml(input: IterateLabHtmlInput): Promise<LabSubagentResult> {
      return runValidatedLabSubcall({
        purpose: 'lab_iterate',
        systemPrompt: LAB_ITERATOR_SYSTEM_PROMPT,
        prompt: [
          `课件标题：${input.title}`,
          `原始教学目标：${input.objective}`,
          `原始需求：${input.prompt}`,
          `本次增量修改指令：${input.instruction}`,
          '当前 HTML 源码：',
          '```html',
          input.currentHtml,
          '```',
        ].join('\n'),
        modelConfig: input.modelConfig,
        timeoutMs: labGenTimeoutMs,
        signal: input.signal,
      });
    },

    /**
     * 基于当前报错课件 HTML 与运行时堆栈，通过独立子调用执行 Self-Healing 修复（含强校验与 1 次定向重试）。
     * @param input 当前课件元信息、错误详情、源码与模型配置
     * @returns
     */
    healHtml(input: HealLabHtmlInput): Promise<LabSubagentResult> {
      return runValidatedLabSubcall({
        purpose: 'lab_heal',
        systemPrompt: LAB_HEALER_SYSTEM_PROMPT,
        prompt: [
          `课件标题：${input.title}`,
          `原始教学目标：${input.objective}`,
          `原始需求：${input.prompt}`,
          `运行时错误：${input.errorDetail}`,
          '当前存在错误的 HTML 源码：',
          '```html',
          input.currentHtml,
          '```',
        ].join('\n'),
        modelConfig: input.modelConfig,
        timeoutMs: healTimeoutMs,
        signal: input.signal,
      });
    },
  };
}

/** 交互课件独立子 Agent 实例类型 */
export type LabSubagent = ReturnType<typeof createLabSubagent>;
