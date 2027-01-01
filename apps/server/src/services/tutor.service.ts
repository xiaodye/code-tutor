import type {
  BridgeSnapshot,
  CreateTurnInput,
  LessonChangeCard,
  ModelConfig,
  ResearchStepRecord,
  TurnRecord,
  TurnToolCallRecord,
} from '@warm-tutor/shared';
import { formatMilestonePrompt, runTutorAgent, type PiStreamFnFactory } from '../agent/index.js';
import type { SseEventBus } from '../redis/sse-bus.js';
import type { LessonRepository } from '../repositories/lesson.repository.js';
import {
  LabNotFoundError,
  SessionNotFoundError,
  type SessionRepository,
} from '../repositories/session.repository.js';
import type { LabService } from './lab.service.js';
import type { ModelConfigService } from './model-config.service.js';
import { extractUrlsFromText, type ResearchService } from './research.service.js';

/** 发起回合时当前用户尚未配置模型。 */
export class TurnModelConfigRequiredError extends Error {
  /** 机器可读错误码 */
  readonly code = 'MODEL_CONFIG_REQUIRED';

  constructor() {
    super('请先在设置中配置大模型后再发起对话');
  }
}

/** 创建 Pi 私教流式对话编排服务所需依赖 */
export interface TutorServiceDependencies {
  /** 会话与回合 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
  /** 解密当前用户的模型配置 */
  modelConfigService: ModelConfigService;
  /** 可选活教材主文档仓储 */
  lessonRepo?: LessonRepository;
  /** 独立课件生成与自修复服务 */
  labService: LabService;
  /** 可选自主联网调研服务（SearXNG 搜索 + SSRF 安全网页抓取） */
  researchService?: ResearchService;
  /** 基于 Redis Stream 的 SSE 事件总线 */
  sseBus: SseEventBus;
  /** 按业务场景返回 Pi 1.x 原生 StreamFn 的工厂 */
  streamFnFactory: PiStreamFnFactory;
}

interface ActiveTurnHandle {
  abort: () => void;
  sessionId: string;
}

/**
 * 创建私教业务服务：负责会话归属校验、PostgreSQL 回合读写、活跃回合中止句柄管理，
 * 并通过单一 `for await` 循环消费 `runTutorAgent` 事件流完成状态归并与单点写入 Redis SSE 总线。
 * @param deps 仓储、课件服务、SSE 总线与最外层 LLM 接缝
 * @returns
 */
export function createTutorService(deps: TutorServiceDependencies) {
  const activeTurns = new Map<string, ActiveTurnHandle>();

  /**
   * 内部消费主私教 Agent 单一事件流，在唯一一处完成状态归并、回合持久化与写入 Redis SSE 总线。
   * @param ctx 回合执行上下文
   * @returns
   */
  const executeAgentTurn = async (ctx: {
    sessionId: string;
    turnId: string;
    userTurnId: string;
    historyTurns: TurnRecord[];
    historyLabsSummary: string[];
    userContent: string;
    input: CreateTurnInput & { modelConfig: ModelConfig };
    latestSnapshot: BridgeSnapshot | null;
    effectiveLabId: string | null;
  }): Promise<void> => {
    const { sessionId, turnId, userTurnId, input } = ctx;
    const turnAbortController = new AbortController();
    let accumulatedText = '';
    let accumulatedThinking = '';
    let latestLabId: string | null = ctx.effectiveLabId;
    const toolCalls: TurnToolCallRecord[] = [];
    const researchSteps: ResearchStepRecord[] = [];
    const changeCards: LessonChangeCard[] = [];
    let terminalPersisted = false;

    activeTurns.set(turnId, {
      sessionId,
      abort: () => turnAbortController.abort(),
    });

    const persistTurnUpdate = (
      status: 'completed' | 'aborted' | 'error',
      labId: string | null = latestLabId,
    ) =>
      deps.sessionRepo
        .updateTurn(turnId, {
          content: accumulatedText,
          thinking: accumulatedThinking,
          status,
          toolCalls,
          researchSteps,
          changeCards,
          labId,
        })
        .catch(() => null);

    try {
      const stream = runTutorAgent({
        sessionId,
        turnId,
        userTurnId,
        historyTurns: ctx.historyTurns,
        historyLabsSummary: ctx.historyLabsSummary,
        userContent: ctx.userContent,
        modelConfig: input.modelConfig,
        latestSnapshot: ctx.latestSnapshot,
        effectiveLabId: ctx.effectiveLabId,
        sectionId: input.sectionId,
        milestone: input.milestone,
        selectionQuote: input.selectionQuote,
        detectedUrls: extractUrlsFromText(ctx.userContent),
        streamFnFactory: deps.streamFnFactory,
        labService: deps.labService,
        lessonRepo: deps.lessonRepo,
        researchService: deps.researchService,
        signal: turnAbortController.signal,
      });

      for await (const payload of stream) {
        if (payload.type === 'thinking_delta') {
          accumulatedThinking += payload.delta;
        } else if (payload.type === 'text_delta') {
          accumulatedText += payload.delta;
        } else if (payload.type === 'tool_end') {
          toolCalls.push({
            toolCallId: payload.toolCallId,
            toolName: payload.toolName,
            summary: payload.summary,
            isError: payload.isError,
          });
        } else if (payload.type === 'research_step') {
          const idx = researchSteps.findIndex((item) => item.stepId === payload.step.stepId);
          if (idx >= 0) {
            researchSteps[idx] = payload.step;
          } else {
            researchSteps.push(payload.step);
          }
        } else if (payload.type === 'lesson_change_card') {
          changeCards.push(payload.card);
        } else if (
          payload.type === 'lab_placeholder_created' ||
          payload.type === 'lab_generated' ||
          payload.type === 'lab_updated'
        ) {
          latestLabId = payload.lab.id;
        } else if (payload.type === 'turn_completed') {
          // 正常完成时以 Agent 终态事件为单一真相源，本地增量累加仅作为中止/异常时的回退副本
          accumulatedText = payload.text;
          accumulatedThinking = payload.thinking;
          latestLabId = payload.labId;
          terminalPersisted = true;
          await persistTurnUpdate('completed', payload.labId);
        } else if (payload.type === 'turn_aborted') {
          terminalPersisted = true;
          await persistTurnUpdate('aborted', latestLabId);
        } else if (payload.type === 'error') {
          terminalPersisted = true;
          await persistTurnUpdate('error', latestLabId);
        }

        await deps.sseBus.publish(turnId, sessionId, payload);
      }
    } catch (err) {
      if (!terminalPersisted) {
        const aborted = turnAbortController.signal.aborted;
        await persistTurnUpdate(aborted ? 'aborted' : 'error', latestLabId);
        await deps.sseBus.publish(
          turnId,
          sessionId,
          aborted
            ? { type: 'turn_aborted', turnId, partialText: accumulatedText }
            : {
                type: 'error',
                code: 'TUTOR_EXECUTION_ERROR',
                message: err instanceof Error ? err.message : String(err),
              },
        );
      }
    } finally {
      activeTurns.delete(turnId);
      deps.sseBus.markFinished(turnId);
    }
  };

  return {
    /**
     * 启动一轮实时私教流式对话（或课件里程碑主动点拨）：
     * 立即在 PostgreSQL 创建用户回合与流式助手回合，并在后台异步驱动主私教 Agent 写入 Redis Stream。
     * @param sessionId 目标学习会话 UUID
     * @param input 用户问题或里程碑载荷与画布快照
     * @param userId 当前登录用户 UUID
     * @returns 助手回合 UUID 与用户输入回合 UUID
     */
    async startTurn(
      sessionId: string,
      input: CreateTurnInput,
      userId: string,
    ): Promise<{ turnId: string; userTurnId: string; sessionId: string }> {
      const session = await deps.sessionRepo.getTurnSession(sessionId, userId);
      if (!session) throw new SessionNotFoundError(sessionId);
      const labs = await deps.sessionRepo.listSessionLabSummaries(sessionId);
      const requestedLabId = input.labId ?? session.activeLabId;
      const effectiveLabId =
        labs.find((lab) => lab.id === requestedLabId?.toLowerCase())?.id ?? null;
      if (input.labId && !effectiveLabId) throw new LabNotFoundError(input.labId);

      const modelConfig = await deps.modelConfigService.getDecryptedConfig(userId);
      if (!modelConfig) throw new TurnModelConfigRequiredError();

      const historyTurns = await deps.sessionRepo.listSessionTurns(sessionId);
      let latestSnapshot = input.milestone?.snapshot ?? input.snapshot ?? null;
      if (effectiveLabId) {
        if (latestSnapshot) {
          await deps.labService.syncSnapshot(effectiveLabId, latestSnapshot).catch(() => {});
        } else {
          latestSnapshot = await deps.sessionRepo.getSessionLabSnapshot(sessionId, effectiveLabId);
        }
      }

      const userContent = input.milestone
        ? input.message?.trim() || formatMilestonePrompt(input.milestone)
        : (input.message?.trim() ?? '');
      if (!userContent) {
        throw new Error('提问内容与里程碑事件不能同时为空');
      }

      // 更新会话元数据（自动以首条提问作为会话标题）
      const nextTitle =
        historyTurns.length === 0 && session.title === '新学习会话'
          ? userContent.slice(0, 36)
          : undefined;
      await deps.sessionRepo.updateSession(sessionId, {
        ...(nextTitle ? { title: nextTitle } : {}),
        modelProvider: modelConfig.provider,
        modelName: modelConfig.model,
      });

      const userTurn = await deps.sessionRepo.createTurn({
        sessionId,
        role: input.milestone ? 'milestone' : 'user',
        content: userContent,
        status: 'completed',
        labId: effectiveLabId,
        milestoneKind: input.milestone?.kind ?? null,
        snapshot: latestSnapshot,
        selectionQuote: input.selectionQuote ?? null,
      });

      const assistantTurn = await deps.sessionRepo.createTurn({
        sessionId,
        role: 'assistant',
        content: '',
        thinking: '',
        status: 'streaming',
        labId: effectiveLabId,
      });

      const turnId = assistantTurn.id;
      deps.sseBus.markActive(turnId);

      // 异步执行主私教 Agent，保证 HTTP 路由可立即挂接 SSE 流读取并支持随时中断与重连
      const historyLabsSummary = labs.map(
        (lab) =>
          `labId=${lab.id} sectionId=${lab.sectionId} title="${lab.title}" status=${lab.status}`,
      );
      void executeAgentTurn({
        sessionId,
        turnId,
        userTurnId: userTurn.id,
        historyTurns,
        historyLabsSummary,
        userContent,
        input: { ...input, modelConfig },
        latestSnapshot,
        effectiveLabId,
      });

      return { turnId, userTurnId: userTurn.id, sessionId };
    },

    /**
     * 优雅中断正在运行的私教回合，立即取消底层 Pi Agent 与独立子调用并持久化中止状态。
     * @param turnId 正在执行的助手回合 UUID
     * @param userId 可选当前登录用户 UUID（用于归属校验）
     * @returns 是否成功命中并触发活跃回合中断
     */
    async abortTurn(
      turnId: string,
      userId?: string,
    ): Promise<{ aborted: boolean; status: string }> {
      const existing = await deps.sessionRepo.getTurnById(turnId, userId);
      if (!existing) {
        return { aborted: false, status: 'not_found' };
      }

      const handle = activeTurns.get(turnId);
      if (handle) {
        handle.abort();
        return { aborted: true, status: 'aborting' };
      }

      if (existing.status === 'streaming') {
        await deps.sessionRepo.updateTurn(turnId, { status: 'aborted' });
        await deps.sseBus.publish(turnId, existing.sessionId, {
          type: 'turn_aborted',
          turnId,
          partialText: existing.content,
        });
        return { aborted: true, status: 'aborted' };
      }
      return { aborted: false, status: existing.status };
    },

    /**
     * 优雅中止指定学习会话下全部正在流式执行的私教回合（用于删除会话前清理活跃任务）。
     * @param sessionId 目标学习会话 UUID
     * @returns 触发中止的活跃回合数量
     */
    abortSessionTurns(sessionId: string): number {
      let abortedCount = 0;
      for (const handle of activeTurns.values()) {
        if (handle.sessionId === sessionId) {
          handle.abort();
          abortedCount += 1;
        }
      }
      return abortedCount;
    },
  };
}

/** Pi 私教对话编排服务实例类型 */
export type TutorService = ReturnType<typeof createTutorService>;
