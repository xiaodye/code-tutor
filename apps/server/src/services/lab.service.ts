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
  /** 按业务场景返回 pi-ai 原生 StreamFn 的工厂 */
  streamFnFactory: PiStreamFnFactory;
  /** 课件生成与原地修改单次超时上限（毫秒，默认 90000） */
  labGenTimeoutMs?: number;
  /** 单次自修复超时上限（毫秒，默认 25000） */
  healTimeoutMs?: number;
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
     * 在后台通过独立课件子 Agent 生成单文件 HTML，校验通过后更新占位记录；
     * 失败时绝不写入残次 HTML，明确落库 `failed` 状态与可读原因。
     * @param labId 占位课件 UUID
     * @param input 生成需求、模型配置与可级联中止的 AbortSignal
     * @returns
     */
    async populateLabPlaceholder(
      labId: string,
      input: GenerateLabHtmlInput,
    ): Promise<InteractiveLab> {
      try {
        const result = await labSubagent.generateHtml(input);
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
     * 通过独立课件子 Agent 生成单文件交互课件并持久化到 PostgreSQL。
     * 校验失败时落库为 `failed`（`html` 为空）以阻止残次页面进入沙箱，供用户点击「重新生成」。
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
      /**
       * 将生成失败的交互课件持久化为 `failed` 态（`html` 留空以阻止残次页面进入沙箱）。
       * @param reason 可读失败原因
       * @returns
       */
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
        const result = await labSubagent.generateHtml({
          title: input.title,
          objective: input.objective,
          prompt: input.prompt,
          modelConfig: input.modelConfig,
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
     * 按课件保存的原始标题、教学目标与需求重新触发独立子 Agent 生成流程。
     * 成功时覆盖 HTML 并重置为 `ready` 与 `repairCount = 0`；失败时保持 `html` 为空并标记 `failed`。
     * @param labId 目标交互式课件 UUID
     * @param modelConfig 当前使用的模型配置
     * @param signal 可选外部中止信号
     * @param userId 可选当前登录用户 UUID（用于归属校验）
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
        const result = await labSubagent.generateHtml({
          title: current.title,
          objective: current.objective,
          prompt: current.prompt,
          modelConfig,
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
        const result = await labSubagent.healHtml({
          title: lab.title,
          objective: lab.objective,
          prompt: lab.prompt,
          errorDetail,
          currentHtml: lab.html,
          modelConfig: input.modelConfig,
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
