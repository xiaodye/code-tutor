import type { ModelConfig, TurnRecord, TutorSsePayload } from '@warm-tutor/shared';
import type { LessonRepository } from '../repositories/lesson.repository.js';
import type { LabService } from '../services/lab.service.js';
import type { ResearchService } from '../services/research.service.js';
import {
  createTutorConvertToLlm,
  hydrateHistoryToPiMessages,
  type TutorDynamicContext,
} from './context.js';
import { runPiAgent } from './model/run-agent.js';
import { isIncompletePiStopReason, type PiStreamFnFactory } from './model/runtime.js';
import { TUTOR_SYSTEM_PROMPT } from './prompts/index.js';
import { createTutorTools, type TutorToolDetails } from './tools/index.js';

/** 运行单轮主私教 Agent 所需的完整领域上下文与外部依赖 */
export interface RunTutorAgentInput extends Omit<TutorDynamicContext, 'currentLesson'> {
  /** 本轮用户提问或格式化后的里程碑提示文本 */
  userContent: string;
  /** 目标学习会话主键（UUID） */
  sessionId: string;
  /** 当前助手回合主键（UUID） */
  turnId: string;
  /** 关联的用户或里程碑输入回合主键（UUID） */
  userTurnId: string;
  /** 按时间正序排列的历史回合记录 */
  historyTurns: TurnRecord[];
  /** 后端解密后的用户模型配置 */
  modelConfig: ModelConfig;
  /** 当前关联或活跃的交互课件 UUID */
  effectiveLabId: string | null;
  /** 按业务场景返回 Pi 1.x 原生 StreamFn 的工厂 */
  streamFnFactory: PiStreamFnFactory;
  /** 交互课件持久化服务 */
  labService: LabService;
  /** 可选活教材主文档仓储 */
  lessonRepo?: LessonRepository;
  /** 可选自主联网调研服务 */
  researchService?: ResearchService;
  /** 可选外部中止信号（用于用户手动中止或删除会话级联取消） */
  signal?: AbortSignal;
}

/** 主 Agent 执行事件；终态正文与思考由回合服务从增量归并，保证先持久化后发布。 */
export type TutorAgentEvent =
  | Exclude<TutorSsePayload, { type: 'turn_completed' | 'turn_aborted' }>
  | {
      /** Agent 正常结束，由回合服务组装完整终态。 */
      type: 'turn_completed';
    }
  | {
      /** Agent 已取消，由回合服务携带已累计的部分文本组装终态。 */
      type: 'turn_aborted';
    };

/**
 * 创建轻量单消费者异步事件队列，将推式回调与后台任务事件桥接为标准 `AsyncGenerator`。
 * @returns 包含 `push`、`close` 与 `consume` 方法的异步队列实例
 */
function createAsyncEventQueue<T>() {
  const buffer: T[] = [];
  let closed = false;
  let notifyNext: (() => void) | null = null;

  const wake = () => {
    const fn = notifyNext;
    notifyNext = null;
    fn?.();
  };

  return {
    push(item: T): void {
      if (closed) return;
      buffer.push(item);
      wake();
    },
    close(): void {
      if (closed) return;
      closed = true;
      wake();
    },
    async *consume(): AsyncGenerator<T> {
      while (true) {
        while (buffer.length > 0) {
          yield buffer.shift()!;
        }
        if (closed) return;
        await new Promise<void>((resolve) => {
          notifyNext = resolve;
        });
      }
    },
  };
}

/**
 * 运行主对话 Pi 1.x 私教 Agent，对外暴露单一 `AsyncGenerator<TutorAgentEvent>` 事件流：
 * - 装配原生 Pi 工具并在唯一一处订阅 `AgentEvent`；
 * - 收口工具 `onUpdate` / `details` 映射（课件只由工具校验后写入，活教材只广播已保存章节）；
 * - 支持外部 `AbortSignal` 级联中止底层 `Agent`。
 * @param input 回合上下文、模型配置、领域仓储与中止信号
 * @returns 结构化 SSE 事件异步生成器
 */
export async function* runTutorAgent(input: RunTutorAgentInput): AsyncGenerator<TutorAgentEvent> {
  const queue = createAsyncEventQueue<TutorAgentEvent>();
  const turnAbortController = new AbortController();

  const onExternalAbort = () => {
    turnAbortController.abort();
  };
  if (input.signal) {
    if (input.signal.aborted) {
      turnAbortController.abort();
    } else {
      input.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const tools = createTutorTools({
    sessionId: input.sessionId,
    turnId: input.turnId,
    labService: input.labService,
    lessonRepo: input.lessonRepo,
    researchService: input.researchService,
  });
  const toolLabels = new Map(tools.map((tool) => [tool.name, tool.label]));

  const producer = (async () => {
    let terminal: Extract<TutorAgentEvent, { type: 'turn_completed' | 'error' }> | undefined;
    try {
      queue.push({
        type: 'turn_started',
        turnId: input.turnId,
        sessionId: input.sessionId,
        userTurnId: input.userTurnId,
      });

      if (turnAbortController.signal.aborted) return;

      // 预拉取当前活教材大纲供 convertToLlm 按需注入；私教回合不读取知识图谱
      const currentLesson = input.lessonRepo
        ? await input.lessonRepo.getBySessionId(input.sessionId).catch(() => null)
        : null;

      if (turnAbortController.signal.aborted) return;

      const { reply, errorMessage } = await runPiAgent({
        sessionId: input.sessionId,
        scene: 'tutor',
        modelConfig: input.modelConfig,
        streamFnFactory: input.streamFnFactory,
        signal: turnAbortController.signal,
        prompt: input.userContent,
        initialState: {
          systemPrompt: TUTOR_SYSTEM_PROMPT,
          thinkingLevel: 'low',
          tools,
          messages: hydrateHistoryToPiMessages(input.historyTurns),
        },
        convertToLlm: createTutorConvertToLlm({
          currentLabId: input.effectiveLabId,
          latestSnapshot: input.latestSnapshot,
          historyLabsSummary: input.historyLabsSummary,
          sectionId: input.sectionId,
          milestone: input.milestone,
          currentLesson,
          selectionQuote: input.selectionQuote,
        }),
        onEvent: (event) => {
          if (event.type === 'message_update') {
            const inner = event.assistantMessageEvent;
            if (inner.type === 'thinking_delta') {
              queue.push({
                type: 'thinking_delta',
                delta: inner.delta,
              });
            } else if (inner.type === 'text_delta') {
              queue.push({
                type: 'text_delta',
                delta: inner.delta,
              });
            }
          } else if (event.type === 'tool_execution_start') {
            queue.push({
              type: 'tool_start',
              toolCallId: event.toolCallId,
              toolName: event.toolName,
              label: toolLabels.get(event.toolName) ?? `正在调用工具 ${event.toolName}...`,
            });
          } else if (event.type === 'tool_execution_update') {
            const partialDetails = event.partialResult?.details as TutorToolDetails | undefined;
            if (partialDetails?.researchStep) {
              queue.push({
                type: 'research_step',
                step: partialDetails.researchStep,
              });
            }
          } else if (event.type === 'tool_execution_end') {
            const details = event.result?.details as TutorToolDetails | undefined;
            if (!event.isError && details) {
              if (details.lessonUpdate) {
                queue.push({
                  type: 'lesson_updated',
                  lesson: details.lessonUpdate.lesson,
                  affectedSectionIds: details.lessonUpdate.affectedSectionIds,
                  changeKind: details.lessonUpdate.changeKind,
                  summary: details.lessonUpdate.summary,
                });
              }
              if (details.lab) {
                queue.push({
                  type: 'lab_generated',
                  lab: details.lab,
                });
              }
              if (details.labUpdated) {
                queue.push({
                  type: 'lab_updated',
                  lab: details.labUpdated.lab,
                  summary: details.labUpdated.summary,
                });
              }
              if (details.changeCard) {
                queue.push({
                  type: 'lesson_change_card',
                  card: details.changeCard,
                });
              }
              if (details.researchStep) {
                queue.push({
                  type: 'research_step',
                  step: details.researchStep,
                });
              }
            }

            const summary =
              details?.summary ??
              (event.isError ? `工具 ${event.toolName} 执行失败` : `已完成 ${event.toolName}`);
            queue.push({
              type: 'tool_end',
              toolCallId: event.toolCallId,
              toolName: event.toolName,
              summary,
              isError: event.isError,
            });
          }
        },
      });
      const stopReason = reply?.stopReason ?? 'error';

      if (stopReason === 'aborted') turnAbortController.abort();
      if (isIncompletePiStopReason(stopReason)) {
        const errMessage =
          reply?.errorMessage || errorMessage || `模型输出未完整结束（stopReason=${stopReason}）`;
        terminal = {
          type: 'error',
          code: 'MODEL_STREAM_ERROR',
          message: errMessage,
        };
      } else {
        terminal = { type: 'turn_completed' };
      }
    } catch (err) {
      terminal = {
        type: 'error',
        code: 'TUTOR_EXECUTION_ERROR',
        message: err instanceof Error ? err.message : String(err),
      };
    } finally {
      if (turnAbortController.signal.aborted) {
        queue.push({ type: 'turn_aborted' });
      } else if (terminal) {
        queue.push(terminal);
      }
      input.signal?.removeEventListener('abort', onExternalAbort);
      queue.close();
    }
  })();

  try {
    for await (const payload of queue.consume()) {
      yield payload;
    }
  } finally {
    turnAbortController.abort();
    queue.close();
    await producer;
  }
}
