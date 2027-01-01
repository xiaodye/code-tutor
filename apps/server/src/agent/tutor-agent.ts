import type {
  BridgeSnapshot,
  CreateTurnInput,
  LessonSelectionQuote,
  ModelConfig,
  TurnRecord,
  TutorSsePayload,
} from '@warm-tutor/shared';
import { Agent } from '@earendil-works/pi-agent-core';
import type { LessonRepository } from '../repositories/lesson.repository.js';
import type { LabService } from '../services/lab.service.js';
import type { ResearchService } from '../services/research.service.js';
import { createTutorConvertToLlm, hydrateHistoryToPiMessages } from './context.js';
import { createLessonStreamTracker } from './lesson-stream-tracker.js';
import {
  isIncompletePiStopReason,
  resolvePiApiKey,
  resolvePiModel,
  type PiStreamFnFactory,
} from './model/runtime.js';
import { TUTOR_SYSTEM_PROMPT } from './prompts/index.js';
import {
  createTutorTools,
  type TutorBackgroundLabSpec,
  type TutorToolDetails,
} from './tools/index.js';

/** 运行单轮主私教 Agent 所需的完整领域上下文与外部依赖 */
export interface RunTutorAgentInput {
  /** 目标学习会话主键（UUID） */
  sessionId: string;
  /** 当前助手回合主键（UUID） */
  turnId: string;
  /** 关联的用户或里程碑输入回合主键（UUID） */
  userTurnId: string;
  /** 按时间正序排列的历史回合记录 */
  historyTurns: TurnRecord[];
  /** 当前会话已挂载交互课件的精简摘要列表 */
  historyLabsSummary: string[];
  /** 本轮用户提问或格式化后的里程碑提示文本 */
  userContent: string;
  /** 后端解密后的用户模型配置 */
  modelConfig: ModelConfig;
  /** 当前活跃交互课件的最新画布状态快照 */
  latestSnapshot: BridgeSnapshot | null;
  /** 当前关联或活跃的交互课件 UUID */
  effectiveLabId: string | null;
  /** 当前操作实验所属的活教材章节标识 */
  sectionId?: string;
  /** 由沙箱里程碑主动唤醒时附带的里程碑载荷 */
  milestone?: CreateTurnInput['milestone'];
  /** 活教材划词引用上下文 */
  selectionQuote?: LessonSelectionQuote;
  /** 从本轮用户输入中预提取的参考链接列表 */
  detectedUrls: string[];
  /** 按业务场景返回 Pi 1.x 原生 StreamFn 的工厂 */
  streamFnFactory: PiStreamFnFactory;
  /** 交互课件持久化与独立子管线服务 */
  labService: LabService;
  /** 可选活教材主文档仓储 */
  lessonRepo?: LessonRepository;
  /** 可选自主联网调研服务 */
  researchService?: ResearchService;
  /** 可选外部中止信号（用于用户手动中止或删除会话级联取消） */
  signal?: AbortSignal;
}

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
 * 运行主对话 Pi 1.x 私教 Agent，对外暴露单一 `AsyncGenerator<TutorSsePayload>` 事件流：
 * - 装配原生 Pi 工具并在唯一一处订阅 `AgentEvent`；
 * - 收口活教材流式参数追踪与补尾、工具 `onUpdate` / `details` 映射与后台异步课件任务；
 * - 支持外部 `AbortSignal` 级联中止底层 `Agent` 与同回合派生的后台课件子调用。
 * @param input 回合上下文、模型配置、领域仓储与中止信号
 * @returns 结构化 SSE 事件异步生成器
 */
export async function* runTutorAgent(input: RunTutorAgentInput): AsyncGenerator<TutorSsePayload> {
  const queue = createAsyncEventQueue<TutorSsePayload>();
  const turnAbortController = new AbortController();
  const agentRef: { current: Agent | null } = { current: null };

  const onExternalAbort = () => {
    turnAbortController.abort();
    agentRef.current?.abort();
  };
  if (input.signal) {
    if (input.signal.aborted) {
      turnAbortController.abort();
    } else {
      input.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  let accumulatedText = '';
  let accumulatedThinking = '';
  let activeLabId: string | null = input.effectiveLabId;
  const backgroundLabTasks: Array<Promise<void>> = [];
  const lessonStreamTracker = createLessonStreamTracker();

  const tools = createTutorTools({
    sessionId: input.sessionId,
    turnId: input.turnId,
    modelConfig: input.modelConfig,
    getActiveLabId: () => activeLabId,
    labService: input.labService,
    lessonRepo: input.lessonRepo,
    researchService: input.researchService,
  });
  const toolLabels = new Map(tools.map((tool) => [tool.name, tool.label]));

  /**
   * 推送占位课件创建事件并在后台拉起独立课件填充任务，把结果、变更定位卡或失败状态汇入同一事件流。
   * @param toolCallId 触发占位创建的工具调用标识
   * @param spec 占位课件与变更卡摘要规格
   */
  const launchBackgroundLab = (toolCallId: string, spec: TutorBackgroundLabSpec) => {
    const { placeholder } = spec;
    activeLabId = placeholder.id;
    queue.push({
      type: 'lab_placeholder_created',
      lab: placeholder,
    });

    if (turnAbortController.signal.aborted) {
      return;
    }

    const task = input.labService
      .populateLabPlaceholder(placeholder.id, {
        title: placeholder.title,
        objective: placeholder.objective,
        prompt: placeholder.prompt,
        modelConfig: input.modelConfig,
        signal: turnAbortController.signal,
      })
      .then((readyLab) => {
        if (turnAbortController.signal.aborted) return;
        activeLabId = readyLab.id;
        queue.push({
          type: 'lab_generated',
          lab: readyLab,
        });
        queue.push({
          type: 'lesson_change_card',
          card: {
            cardId: `card-${toolCallId}-${spec.cardIdSuffix}`,
            targetType: 'lab',
            sectionId: readyLab.sectionId,
            labId: readyLab.id,
            summary: spec.readySummary,
            changeKind: 'created',
          },
        });
      })
      .catch((err) => {
        if (turnAbortController.signal.aborted) return;
        const reason = err instanceof Error ? err.message : String(err);
        queue.push({
          type: 'lab_healing_status',
          labId: placeholder.id,
          status: 'failed',
          attempt: 0,
          maxAttempts: 2,
          circuitBroken: false,
          message: `交互式课件后台构建失败：${reason}`,
        });
      });

    backgroundLabTasks.push(task);
  };

  const producer = (async () => {
    let unsubscribe: (() => void) | null = null;
    try {
      queue.push({
        type: 'turn_started',
        turnId: input.turnId,
        sessionId: input.sessionId,
        userTurnId: input.userTurnId,
      });

      if (turnAbortController.signal.aborted) {
        queue.push({
          type: 'turn_aborted',
          turnId: input.turnId,
          partialText: accumulatedText,
        });
        return;
      }

      // 预拉取当前活教材大纲供 convertToLlm 按需注入；私教回合不读取知识图谱
      const currentLesson = input.lessonRepo
        ? await input.lessonRepo.getBySessionId(input.sessionId).catch(() => null)
        : null;

      if (turnAbortController.signal.aborted) {
        queue.push({
          type: 'turn_aborted',
          turnId: input.turnId,
          partialText: accumulatedText,
        });
        return;
      }

      const model = resolvePiModel(input.modelConfig);
      const streamFn = input.streamFnFactory('tutor');
      const agent = new Agent({
        sessionId: input.sessionId,
        streamFn,
        getApiKey: () => resolvePiApiKey(input.modelConfig),
        initialState: {
          systemPrompt: TUTOR_SYSTEM_PROMPT,
          model,
          thinkingLevel: 'low',
          tools,
          messages: hydrateHistoryToPiMessages(input.historyTurns),
        },
        convertToLlm: createTutorConvertToLlm({
          userContent: input.userContent,
          latestSnapshot: input.latestSnapshot,
          historyLabsSummary: input.historyLabsSummary,
          sectionId: input.sectionId,
          milestone: input.milestone,
          detectedUrls: input.detectedUrls,
          currentLesson,
          selectionQuote: input.selectionQuote,
        }),
      });
      agentRef.current = agent;

      unsubscribe = agent.subscribe((event) => {
        if (event.type === 'message_update') {
          const inner = event.assistantMessageEvent;
          if (inner.type === 'thinking_delta') {
            accumulatedThinking += inner.delta;
            queue.push({
              type: 'thinking_delta',
              delta: inner.delta,
            });
          } else if (inner.type === 'text_delta') {
            accumulatedText += inner.delta;
            queue.push({
              type: 'text_delta',
              delta: inner.delta,
            });
          } else if (inner.type === 'toolcall_delta') {
            // 流式参数解析阶段即时推送活教材章节增量，实现首轮边写边读体验
            const block = inner.partial.content[inner.contentIndex];
            if (
              block &&
              block.type === 'toolCall' &&
              block.name === 'create_living_textbook' &&
              block.arguments &&
              typeof block.arguments === 'object'
            ) {
              const deltas = lessonStreamTracker.pushPartialArgs(block.arguments);
              for (const delta of deltas) {
                if (turnAbortController.signal.aborted) break;
                queue.push({
                  type: 'lesson_stream_delta',
                  delta,
                });
              }
            }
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
            if (details.lessonStreamFinal) {
              const remainingDeltas = lessonStreamTracker.flushFinal(details.lessonStreamFinal);
              for (const delta of remainingDeltas) {
                if (turnAbortController.signal.aborted) break;
                queue.push({
                  type: 'lesson_stream_delta',
                  delta,
                });
              }
            }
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
              activeLabId = details.lab.id;
              queue.push({
                type: 'lab_generated',
                lab: details.lab,
              });
            }
            if (details.labUpdated) {
              activeLabId = details.labUpdated.lab.id;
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
            if (details.backgroundLab) {
              launchBackgroundLab(event.toolCallId, details.backgroundLab);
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
      });

      await agent.prompt(input.userContent);

      let lastAssistant = undefined;
      for (let i = agent.state.messages.length - 1; i >= 0; i -= 1) {
        const candidate = agent.state.messages[i];
        if (candidate && candidate.role === 'assistant') {
          lastAssistant = candidate;
          break;
        }
      }

      const stopReason =
        lastAssistant && lastAssistant.role === 'assistant' ? lastAssistant.stopReason : 'stop';

      if (turnAbortController.signal.aborted || stopReason === 'aborted') {
        queue.push({
          type: 'turn_aborted',
          turnId: input.turnId,
          partialText: accumulatedText,
        });
        return;
      }

      if (isIncompletePiStopReason(stopReason)) {
        const errMessage =
          (lastAssistant && lastAssistant.role === 'assistant' && lastAssistant.errorMessage) ||
          agent.state.errorMessage ||
          `模型输出未完整结束（stopReason=${stopReason}）`;
        queue.push({
          type: 'error',
          code: 'MODEL_STREAM_ERROR',
          message: errMessage,
        });
        return;
      }

      // 等待同回合启动的后台异步交互课件任务完成（中止时立即级联取消并保留已生成活教材）
      if (backgroundLabTasks.length > 0 && !turnAbortController.signal.aborted) {
        await Promise.allSettled(backgroundLabTasks);
      }

      // 后台实验等待期间若用户触发中止，必须产出 turn_aborted，严禁误标 completed
      if (turnAbortController.signal.aborted) {
        queue.push({
          type: 'turn_aborted',
          turnId: input.turnId,
          partialText: accumulatedText,
        });
        return;
      }

      queue.push({
        type: 'turn_completed',
        turnId: input.turnId,
        text: accumulatedText,
        thinking: accumulatedThinking,
        labId: activeLabId,
      });
    } catch (err) {
      if (turnAbortController.signal.aborted) {
        queue.push({
          type: 'turn_aborted',
          turnId: input.turnId,
          partialText: accumulatedText,
        });
      } else {
        const message = err instanceof Error ? err.message : String(err);
        queue.push({
          type: 'error',
          code: 'TUTOR_EXECUTION_ERROR',
          message,
        });
      }
    } finally {
      unsubscribe?.();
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
    agentRef.current?.abort();
    queue.close();
    await producer;
  }
}
