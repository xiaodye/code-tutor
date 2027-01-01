import { z } from 'zod';
import type {
  BridgeSnapshot,
  HealLabInput,
  HealLabResult,
  InteractiveLab,
  ModelConfig,
  TutorSsePayload,
} from '@warm-tutor/shared';
import {
  createLabSubagent,
  type GenerateLabHtmlInput,
  type PiStreamFnFactory,
} from '../agent/index.js';
import { LabNotFoundError, type SessionRepository } from '../repositories/session.repository.js';
import { ModelConfigError, type ModelConfigService } from './model-config.service.js';

/** 交互课件单次生成流程允许的最大自动修复次数（硬性熔断上限） */
export const MAX_AUTO_LAB_REPAIRS = 2;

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

/** 创建交互课件状态机与持久化协调服务所需的依赖 */
export interface LabServiceDependencies {
  /** 会话与课件 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
  /** 解密当前用户的模型配置 */
  modelConfigService: ModelConfigService;
  /** 按业务场景返回 pi-ai 原生 StreamFn 的工厂 */
  streamFnFactory: PiStreamFnFactory;
  /** 课件生成与原地修改单次超时上限（毫秒，默认 90000） */
  labGenTimeoutMs?: number;
  /** 单次自修复超时上限（毫秒，默认 25000） */
  healTimeoutMs?: number;
}

/** 单次课件创建的生成要求与归属。 */
interface LabCreationInput extends GenerateLabHtmlInput {
  /** 所属学习会话 UUID */
  sessionId: string;
  /** 发起创建的助手回合 UUID */
  turnId?: string | null;
  /** 在活教材中的章节锚点，默认 lab */
  sectionId?: string;
}

/** 生成操作统一持久化的状态字段。 */
interface GeneratedLabPatch {
  /** 通过校验的文档，或失败时的空字符串 */
  html: string;
  /** 生成最终状态 */
  status: 'ready' | 'failed';
  /** 失败原因；成功时清空旧错误 */
  lastError: string | null;
}

/**
 * 创建交互课件业务服务：
 * 负责 PostgreSQL 持久化、课件状态机流转（`generating` / `healing` / `ready` / `failed`）、
 * 自动修复次数硬熔断与进度事件回调；底层提示词构造、独立子调用与 HTML 强校验重试委托给 `lab-subagent`。
 * @param deps 仓储、最外层 LLM 接缝与超时配置
 * @returns
 */
export function createLabService(deps: LabServiceDependencies) {
  const labSubagent = createLabSubagent({
    streamFnFactory: deps.streamFnFactory,
    labGenTimeoutMs: deps.labGenTimeoutMs,
    healTimeoutMs: deps.healTimeoutMs,
  });

  /**
   * 生成并校验课件后统一写入成功或失败状态。
   * @param input 课件要求、模型与取消信号
   * @param save 写入新课件或更新已有课件
   * @param skipAbortedCreation 同步创建中止时跳过新行写入
   * @returns
   */
  async function generateAndSave(
    input: GenerateLabHtmlInput,
    save: (patch: GeneratedLabPatch) => Promise<InteractiveLab>,
    skipAbortedCreation = false,
  ): Promise<RegenerateLabResult> {
    let html: string;
    try {
      const result = await labSubagent.generateHtml(input);
      input.signal?.throwIfAborted();
      if (!result.ok) throw new Error(result.message);
      html = result.html;
    } catch (err) {
      if (skipAbortedCreation && input.signal?.aborted) throw err;
      const reason = err instanceof Error ? err.message : String(err);
      const lab = await save({ status: 'failed', html: '', lastError: reason });
      return { ok: false, lab, error: reason };
    }
    const lab = await save({ status: 'ready', html, lastError: null });
    return { ok: true, lab };
  }

  /**
   * 写回占位或重试课件。生成成功时重置修复计数。
   * @param id 已存在的课件 UUID
   * @param patch 生成最终状态
   * @returns
   */
  function saveGeneratedLab(id: string, patch: GeneratedLabPatch) {
    return deps.sessionRepo.updateLab(id, {
      ...patch,
      ...(patch.status === 'ready' ? { repairCount: 0 } : {}),
    });
  }

  return {
    /**
     * 写入课件占位并立即启动生成任务，让导师继续当前回合。
     * @param input 课件生成请求与回合取消信号
     * @returns 供调用方发布占位及等待结果的任务句柄
     */
    async startBackgroundLab(input: LabCreationInput) {
      const placeholder = await deps.sessionRepo.createLab({
        ...input,
        html: '',
        status: 'generating',
        maxRepairs: MAX_AUTO_LAB_REPAIRS,
      });
      const result = generateAndSave(input, (patch) =>
        saveGeneratedLab(placeholder.id, patch),
      ).catch((err: unknown) => ({
        ok: false as const,
        lab: placeholder,
        error: err instanceof Error ? err.message : String(err),
      }));
      return { placeholder, result };
    },

    /**
     * 同步生成课件。生成失败时保存原因并返回可重试的课件记录。
     * @param input 课件生成请求上下文与教学目标
     * @returns
     */
    async generateLab(input: LabCreationInput): Promise<InteractiveLab> {
      const { lab } = await generateAndSave(
        input,
        (patch) =>
          deps.sessionRepo.createLab({
            ...input,
            ...patch,
            maxRepairs: MAX_AUTO_LAB_REPAIRS,
          }),
        true,
      );
      return lab;
    },

    /**
     * 校验课件归属后，用保存的要求和当前用户配置重新生成。
     * @param labId 目标课件 UUID
     * @param userId 当前登录用户 UUID
     * @param signal 请求取消信号
     * @returns
     */
    async regenerateLab(
      labId: string,
      userId: string,
      signal?: AbortSignal,
    ): Promise<RegenerateLabResult> {
      const current = await deps.sessionRepo.getLabById(labId, userId);
      if (!current) throw new LabNotFoundError(labId);
      const modelConfig = await deps.modelConfigService.getDecryptedConfig(userId);
      if (!modelConfig) {
        throw new ModelConfigError(
          'MODEL_CONFIG_REQUIRED',
          '请先在设置中配置大模型后再重新生成课件',
        );
      }
      await deps.sessionRepo.updateLab(labId, { status: 'generating', lastError: null });
      return generateAndSave({ ...current, modelConfig, signal }, (patch) =>
        saveGeneratedLab(labId, patch),
      );
    },

    /**
     * 基于现有课件 HTML 与修改意图，通过独立子 Agent 原地增量修改并覆写主表记录。
     * 校验失败时绝不破坏原有可用 HTML 源码。
     * @param input 目标课件 ID、修改指令与模型配置
     * @returns
     */
    async iterateLab(input: {
      sessionId: string;
      labId: string;
      instruction: string;
      modelConfig: ModelConfig;
      signal?: AbortSignal;
    }): Promise<InteractiveLab> {
      if (!z.uuid().safeParse(input.labId).success) throw new LabNotFoundError(input.labId);
      const current = await deps.sessionRepo.getSessionLab(input.sessionId, input.labId);
      if (!current) throw new LabNotFoundError(input.labId);

      const result = await labSubagent.iterateHtml({
        title: current.title,
        objective: current.objective,
        prompt: current.prompt,
        instruction: input.instruction,
        currentHtml: current.html,
        modelConfig: input.modelConfig,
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
     * 先验证课件归属与模型配置，供 JSON 和 SSE 复用已读取的资源。
     * @param labId 目标课件 UUID
     * @param userId 当前登录用户 UUID
     * @param input 运行时报错信息与堆栈
     * @returns 已校验的课件会话 UUID 和修复操作
     */
    async prepareHeal(labId: string, userId: string, input: HealLabInput) {
      const lab = await deps.sessionRepo.getLabById(labId, userId);
      if (!lab) throw new LabNotFoundError(labId);
      const modelConfig = await deps.modelConfigService.getDecryptedConfig(userId);
      if (!modelConfig) {
        throw new ModelConfigError(
          'MODEL_CONFIG_REQUIRED',
          '请先在设置中配置大模型后再触发课件修复',
        );
      }
      return {
        sessionId: lab.sessionId,
        /**
         * 执行一次课件修复并按需报告进度。
         * @param signal 连接取消信号
         * @param emit 可选修复 SSE 写入器
         * @returns 修复结果以及当前课件
         */
        async run(
          signal: AbortSignal,
          emit?: (payload: TutorSsePayload) => Promise<void>,
        ): Promise<HealLabResult> {
          const maxAttempts = lab.maxRepairs;
          const errorDetail = [
            input.errorMessage,
            input.line !== undefined
              ? `at line ${input.line}${input.col ? `:${input.col}` : ''}`
              : '',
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
            const result = await labSubagent.healHtml({
              title: lab.title,
              objective: lab.objective,
              prompt: lab.prompt,
              errorDetail,
              currentHtml: lab.html,
              modelConfig,
              signal,
            });

            signal.throwIfAborted();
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
    },
  };
}

/** 交互课件生成与自修复服务实例类型 */
export type LabService = ReturnType<typeof createLabService>;
