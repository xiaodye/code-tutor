import type {
  BridgeSnapshot,
  CreateTurnInput,
  LlmStreamPort,
  TurnRecord,
  TurnToolCallRecord,
} from '@code-tutor/shared';
import { Agent } from '@mariozechner/pi-agent-core';
import type { Message, TextContent } from '@mariozechner/pi-ai';
import { resolvePiModel } from '../agent/pi-model-factory.js';
import { createPiStreamFn } from '../agent/pi-stream-adapter.js';
import type { SseEventBus } from '../redis/sse-bus.js';
import type { createMemoryRepository } from '../repositories/memory.repository.js';
import {
  SessionNotFoundError,
  type SessionRepository,
} from '../repositories/session.repository.js';

const SOCRATIC_SYSTEM_PROMPT = `你是 CodeTutor 苏格拉底式计算机科学深度学习私教。
教学原则：
1. 先诊断学习者当前的理解盲区，循序渐进通过反问、类比与关键不变量引导思考，避免一上来直接剧透完整答案。
2. 回答保持精炼、结构清晰，鼓励学习者用自己的语言推导结论。
3. 若上下文附带了历史薄弱概念或画布状态快照，请结合这些信息给出个性化引导。`;

/** 创建 Pi 私教流式对话编排服务所需依赖 */
export interface TutorServiceDependencies {
  /** 会话与回合 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
  /** 知识图谱仓储（用于在 convertToLlm 钩子中召回薄弱概念上下文） */
  memoryRepo: ReturnType<typeof createMemoryRepository>;
  /** 基于 Redis Stream 的 SSE 事件总线 */
  sseBus: SseEventBus;
  /** 可选最外层 LLM 测试接缝 */
  llm?: LlmStreamPort;
}

interface ActiveTurnHandle {
  abort: () => void;
  sessionId: string;
}

function hydrateHistoryToPiMessages(turns: TurnRecord[]): Message[] {
  const messages: Message[] = [];
  for (const turn of turns) {
    if (!turn.content && turn.role === 'assistant') continue;
    const timestamp = new Date(turn.createdAt).getTime();
    if (turn.role === 'user' || turn.role === 'milestone') {
      messages.push({ role: 'user', content: turn.content, timestamp });
    } else if (turn.role === 'assistant') {
      messages.push({
        role: 'assistant',
        content: [{ type: 'text', text: turn.content }],
        api: 'openai-completions',
        provider: 'openai',
        model: 'history',
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: 'stop',
        timestamp,
      });
    }
  }
  return messages;
}

/**
 * 创建单主 Pi Agent 私教编排服务：
 * 负责苏格拉底式对话、多模型路由、Redis Stream SSE 推送与优雅中断。
 * @param deps 仓储、SSE 总线与最外层 LLM 接缝
 * @returns
 */
export function createTutorService(deps: TutorServiceDependencies) {
  const activeTurns = new Map<string, ActiveTurnHandle>();

  return {
    /**
     * 启动一轮实时私教流式对话：立即在 PostgreSQL 创建用户与流式助手回合，并异步驱动 Pi Agent 写入 Redis Stream。
     * @param sessionId 目标学习会话 UUID
     * @param input 用户提问、模型配置与可选画布快照
     * @returns
     */
    async startTurn(
      sessionId: string,
      input: CreateTurnInput,
    ): Promise<{ turnId: string; userTurnId: string; sessionId: string }> {
      const detail = await deps.sessionRepo.getSessionDetail(sessionId);
      if (!detail) throw new SessionNotFoundError(sessionId);

      const userContent = input.message.trim();
      const nextTitle =
        detail.turns.length === 0 && detail.session.title === '新学习会话'
          ? userContent.slice(0, 36)
          : undefined;
      await deps.sessionRepo.updateSession(sessionId, {
        ...(nextTitle ? { title: nextTitle } : {}),
        modelProvider: input.modelConfig.provider,
        modelName: input.modelConfig.model,
      });

      const userTurn = await deps.sessionRepo.createTurn({
        sessionId,
        role: 'user',
        content: userContent,
        status: 'completed',
        snapshot: input.snapshot ?? null,
      });

      const assistantTurn = await deps.sessionRepo.createTurn({
        sessionId,
        role: 'assistant',
        content: '',
        thinking: '',
        status: 'streaming',
      });

      const turnId = assistantTurn.id;
      deps.sseBus.markActive(turnId);

      void this.executeAgentTurn({
        sessionId,
        turnId,
        userTurnId: userTurn.id,
        historyTurns: detail.turns,
        userContent,
        input,
        latestSnapshot: input.snapshot ?? null,
      });

      return { turnId, userTurnId: userTurn.id, sessionId };
    },

    /**
     * 优雅中断正在运行的私教回合，立即取消底层 Pi Agent 调用并持久化中止状态。
     * @param turnId 正在执行的助手回合 UUID
     * @returns
     */
    async abortTurn(turnId: string): Promise<{ aborted: boolean; status: string }> {
      const handle = activeTurns.get(turnId);
      if (handle) {
        handle.abort();
        return { aborted: true, status: 'aborting' };
      }

      const existing = await deps.sessionRepo.getTurnById(turnId);
      if (!existing) {
        return { aborted: false, status: 'not_found' };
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
     * 内部执行单主 Pi Agent 回合并将结构化增量写入 Redis Stream。
     * @param ctx 回合执行上下文
     */
    async executeAgentTurn(ctx: {
      sessionId: string;
      turnId: string;
      userTurnId: string;
      historyTurns: TurnRecord[];
      userContent: string;
      input: CreateTurnInput;
      latestSnapshot: BridgeSnapshot | null;
    }): Promise<void> {
      const { sessionId, turnId, userTurnId, input } = ctx;
      let accumulatedText = '';
      let accumulatedThinking = '';
      const toolCalls: TurnToolCallRecord[] = [];
      let abortedByUser = false;

      const model = resolvePiModel(input.modelConfig);
      const streamFn = createPiStreamFn(deps.llm, 'tutor');

      const weakConceptSummary = await deps.memoryRepo
        .listGraph()
        .then((graph) =>
          graph.nodes
            .filter((node) => node.mastery === 'red')
            .slice(0, 5)
            .map((node) => `${node.title}(${node.slug}): ${node.notes || '待巩固'}`),
        )
        .catch(() => [] as string[]);

      const agent = new Agent({
        sessionId,
        streamFn,
        getApiKey: () =>
          input.modelConfig.apiKey ||
          (input.modelConfig.provider === 'ollama' ? 'ollama-local' : undefined),
        initialState: {
          systemPrompt: SOCRATIC_SYSTEM_PROMPT,
          model,
          thinkingLevel: 'low',
          tools: [],
          messages: hydrateHistoryToPiMessages(ctx.historyTurns),
        },
        convertToLlm: (agentMessages) => {
          const standard = agentMessages.filter(
            (m): m is Message =>
              m.role === 'user' || m.role === 'assistant' || m.role === 'toolResult',
          );

          const contextLines: string[] = [];
          if (ctx.latestSnapshot) {
            contextLines.push(
              `[最新交互课件画布快照 syncState] ${JSON.stringify(ctx.latestSnapshot)}`,
            );
          }
          if (weakConceptSummary.length > 0) {
            contextLines.push(`[历史薄弱概念参考] ${weakConceptSummary.join('；')}`);
          }
          if (contextLines.length === 0 || standard.length === 0) return standard;

          const cloned = [...standard];
          for (let i = cloned.length - 1; i >= 0; i -= 1) {
            const candidate = cloned[i];
            if (candidate && candidate.role === 'user') {
              const originalText =
                typeof candidate.content === 'string'
                  ? candidate.content
                  : candidate.content
                      .filter((c): c is TextContent => c.type === 'text')
                      .map((c) => c.text)
                      .join('\n');
              cloned[i] = {
                ...candidate,
                content: `${contextLines.join('\n')}\n\n${originalText}`,
              };
              break;
            }
          }
          return cloned;
        },
      });

      activeTurns.set(turnId, {
        sessionId,
        abort: () => {
          abortedByUser = true;
          agent.abort();
        },
      });

      const unsubscribe = agent.subscribe(async (event) => {
        if (event.type === 'message_update') {
          const inner = event.assistantMessageEvent;
          if (inner.type === 'thinking_delta') {
            accumulatedThinking += inner.delta;
            await deps.sseBus.publish(turnId, sessionId, {
              type: 'thinking_delta',
              delta: inner.delta,
            });
          } else if (inner.type === 'text_delta') {
            accumulatedText += inner.delta;
            await deps.sseBus.publish(turnId, sessionId, {
              type: 'text_delta',
              delta: inner.delta,
            });
          }
        } else if (event.type === 'tool_execution_start') {
          await deps.sseBus.publish(turnId, sessionId, {
            type: 'tool_start',
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            label: `正在调用工具 ${event.toolName}...`,
          });
        } else if (event.type === 'tool_execution_end') {
          const summary = event.isError
            ? `工具 ${event.toolName} 执行失败`
            : `已完成 ${event.toolName}`;
          toolCalls.push({
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            summary,
            isError: event.isError,
          });
          await deps.sseBus.publish(turnId, sessionId, {
            type: 'tool_end',
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            summary,
            isError: event.isError,
          });
        }
      });

      try {
        await deps.sseBus.publish(turnId, sessionId, {
          type: 'turn_started',
          turnId,
          sessionId,
          userTurnId,
        });

        await agent.prompt(ctx.userContent);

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

        if (abortedByUser || stopReason === 'aborted') {
          await deps.sessionRepo.updateTurn(turnId, {
            content: accumulatedText,
            thinking: accumulatedThinking,
            status: 'aborted',
            toolCalls,
          });
          await deps.sseBus.publish(turnId, sessionId, {
            type: 'turn_aborted',
            turnId,
            partialText: accumulatedText,
          });
          return;
        }

        if (stopReason === 'error') {
          const errMessage =
            (lastAssistant && lastAssistant.role === 'assistant' && lastAssistant.errorMessage) ||
            agent.state.errorMessage ||
            '模型流式推理失败';
          await deps.sessionRepo.updateTurn(turnId, {
            content: accumulatedText,
            thinking: accumulatedThinking,
            status: 'error',
            toolCalls,
          });
          await deps.sseBus.publish(turnId, sessionId, {
            type: 'error',
            code: 'MODEL_STREAM_ERROR',
            message: errMessage,
          });
          return;
        }

        if (lastAssistant && lastAssistant.role === 'assistant') {
          const { input: inputTokens, output: outputTokens } = lastAssistant.usage;
          if (inputTokens > 0 || outputTokens > 0) {
            await deps.sseBus.publish(turnId, sessionId, {
              type: 'usage',
              inputTokens,
              outputTokens,
            });
          }
        }

        await deps.sessionRepo.updateTurn(turnId, {
          content: accumulatedText,
          thinking: accumulatedThinking,
          status: 'completed',
          toolCalls,
        });

        await deps.sseBus.publish(turnId, sessionId, {
          type: 'turn_completed',
          turnId,
          text: accumulatedText,
          thinking: accumulatedThinking,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await deps.sessionRepo.updateTurn(turnId, {
          content: accumulatedText,
          thinking: accumulatedThinking,
          status: abortedByUser ? 'aborted' : 'error',
          toolCalls,
        });

        if (abortedByUser) {
          await deps.sseBus.publish(turnId, sessionId, {
            type: 'turn_aborted',
            turnId,
            partialText: accumulatedText,
          });
        } else {
          await deps.sseBus.publish(turnId, sessionId, {
            type: 'error',
            code: 'TUTOR_EXECUTION_ERROR',
            message,
          });
        }
      } finally {
        unsubscribe();
        activeTurns.delete(turnId);
        deps.sseBus.markFinished(turnId);
      }
    },
  };
}

/** Pi 私教对话编排服务实例类型 */
export type TutorService = ReturnType<typeof createTutorService>;
