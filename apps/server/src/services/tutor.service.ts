import type {
  BridgeSnapshot,
  CreateTurnInput,
  InteractiveLab,
  LlmStreamPort,
  TurnRecord,
  TurnToolCallRecord,
} from '@code-tutor/shared';
import { Agent, type AgentTool } from '@mariozechner/pi-agent-core';
import { Type, type Message, type TextContent } from '@mariozechner/pi-ai';
import { resolvePiModel } from '../agent/pi-model-factory.js';
import { createPiStreamFn } from '../agent/pi-stream-adapter.js';
import type { SseEventBus } from '../redis/sse-bus.js';
import type { createMemoryRepository } from '../repositories/memory.repository.js';
import {
  SessionNotFoundError,
  type SessionRepository,
} from '../repositories/session.repository.js';
import type { LabService } from './lab.service.js';
import type { SourceService } from './source.service.js';

const SOCRATIC_SYSTEM_PROMPT = `你是 CodeTutor 苏格拉底式计算机科学深度学习私教。
教学原则：
1. 先诊断学习者当前的理解盲区，循序渐进通过反问、类比与关键不变量引导思考，避免一上来直接剧透完整答案。
2. 讲解抽象算法、分布式协议或运行时机制时，优先调用 generate_interactive_lab 工具生成可调节参数、可单步推演的交互课件。
3. 当学习者关联了源码工作区时，遵循“list_source_tree -> get_file_symbols -> read_source_lines / search_source”顺序精准跳读源码，并在回答中使用 [path:startLine-endLine] 或 [path:line] 格式标注可点击定位的源码引用。
4. 若上下文附带了交互课件的最新画布状态快照或里程碑事件，请直接结合快照中的具体参数与实验现象给出精准点拨。`;

const TOOL_LABELS: Record<string, string> = {
  generate_interactive_lab: '正在生成交互式实验课件...',
  list_source_tree: '正在浏览源码目录树...',
  get_file_symbols: '正在提取文件 AST 符号大纲...',
  read_source_lines: '正在精准读取源码片段...',
  search_source: '正在检索源码关键词...',
};

/** 创建 Pi 私教流式对话编排服务所需依赖 */
export interface TutorServiceDependencies {
  /** 会话与回合 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
  /** 知识图谱仓储（用于在 convertToLlm 钩子中召回薄弱概念上下文） */
  memoryRepo: ReturnType<typeof createMemoryRepository>;
  /** 独立课件生成与自修复服务 */
  labService: LabService;
  /** 源码目录与 AST 导航服务 */
  sourceService: SourceService;
  /** 基于 Redis Stream 的 SSE 事件总线 */
  sseBus: SseEventBus;
  /** 可选最外层 LLM 测试接缝 */
  llm?: LlmStreamPort;
}

interface ActiveTurnHandle {
  abort: () => void;
  sessionId: string;
}

function formatMilestonePrompt(input: NonNullable<CreateTurnInput['milestone']>): string {
  const kindLabel: Record<typeof input.kind, string> = {
    stuck: '卡壳求助',
    repeated_mistake: '连续答错',
    lab_complete: '实验通关',
    checkpoint: '关键检查点',
  };
  return `[交互课件里程碑 · ${kindLabel[input.kind]}] ${input.summary}`;
}

function hydrateHistoryToPiMessages(turns: TurnRecord[]): Message[] {
  const messages: Message[] = [];
  for (const turn of turns) {
    if (!turn.content && turn.role === 'assistant') continue;
    const timestamp = new Date(turn.createdAt).getTime();
    if (turn.role === 'user' || turn.role === 'milestone') {
      messages.push({
        role: 'user',
        content: turn.content,
        timestamp,
      });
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
 * 负责苏格拉底式对话、工具编排、`convertToLlm` 动态上下文注入、Redis Stream SSE 推送与优雅中断。
 * @param deps 仓储、课件服务、源码服务、SSE 总线与最外层 LLM 接缝
 * @returns
 */
export function createTutorService(deps: TutorServiceDependencies) {
  const activeTurns = new Map<string, ActiveTurnHandle>();

  return {
    /**
     * 启动一轮实时私教流式对话（或课件里程碑主动点拨）：
     * 立即在 PostgreSQL 创建用户回合与流式助手回合，并在后台异步驱动 Pi Agent 写入 Redis Stream。
     * @param sessionId 目标学习会话 UUID
     * @param input 用户问题或里程碑载荷、模型配置与画布快照
     * @returns 助手回合 UUID 与用户输入回合 UUID
     */
    async startTurn(
      sessionId: string,
      input: CreateTurnInput,
    ): Promise<{ turnId: string; userTurnId: string; sessionId: string }> {
      const detail = await deps.sessionRepo.getSessionDetail(sessionId);
      if (!detail) throw new SessionNotFoundError(sessionId);

      const effectiveLabId = input.labId ?? detail.session.activeLabId ?? null;
      const effectiveWorkspaceId = input.workspaceId ?? detail.session.activeWorkspaceId ?? null;

      // 优先使用请求携带快照；否则回退到当前活跃课件在 PG 持久化的最新 syncState 快照
      let latestSnapshot: BridgeSnapshot | null =
        input.milestone?.snapshot ?? input.snapshot ?? null;
      if (!latestSnapshot && effectiveLabId) {
        const currentLab = await deps.sessionRepo.getLabById(effectiveLabId);
        if (currentLab?.snapshot) {
          latestSnapshot = currentLab.snapshot;
        }
      } else if (latestSnapshot && effectiveLabId) {
        await deps.labService.syncSnapshot(effectiveLabId, latestSnapshot).catch(() => {});
      }

      const userContent = input.milestone
        ? input.message?.trim() || formatMilestonePrompt(input.milestone)
        : (input.message?.trim() ?? '');
      if (!userContent) {
        throw new Error('提问内容与里程碑事件不能同时为空');
      }

      // 更新会话元数据（自动以首条提问作为会话标题）
      const nextTitle =
        detail.turns.length === 0 && detail.session.title === '新学习会话'
          ? userContent.slice(0, 36)
          : undefined;
      await deps.sessionRepo.updateSession(sessionId, {
        ...(nextTitle ? { title: nextTitle } : {}),
        modelProvider: input.modelConfig.provider,
        modelName: input.modelConfig.model,
        ...(effectiveWorkspaceId ? { activeWorkspaceId: effectiveWorkspaceId } : {}),
      });

      const userTurn = await deps.sessionRepo.createTurn({
        sessionId,
        role: input.milestone ? 'milestone' : 'user',
        content: userContent,
        status: 'completed',
        labId: effectiveLabId,
        milestoneKind: input.milestone?.kind ?? null,
        snapshot: latestSnapshot,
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

      // 异步执行 Pi Agent，保证 HTTP 路由可立即挂接 SSE 流读取并支持随时中断与重连
      void this.executeAgentTurn({
        sessionId,
        turnId,
        userTurnId: userTurn.id,
        historyTurns: detail.turns,
        userContent,
        input,
        latestSnapshot,
        effectiveLabId,
        effectiveWorkspaceId,
      });

      return { turnId, userTurnId: userTurn.id, sessionId };
    },

    /**
     * 优雅中断正在运行的私教回合，立即取消底层 Pi Agent 与独立子调用并持久化中止状态。
     * @param turnId 正在执行的助手回合 UUID
     * @returns 是否成功命中并触发活跃回合中断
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

    /**
     * 内部执行主 Pi Agent 回合：配置工具、挂载 `convertToLlm` 上下文注入并流式写入 Redis Stream。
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
      effectiveLabId: string | null;
      effectiveWorkspaceId: string | null;
    }): Promise<void> {
      const { sessionId, turnId, userTurnId, input } = ctx;
      let accumulatedText = '';
      let accumulatedThinking = '';
      const labState: { current: InteractiveLab | null } = { current: null };
      const toolCalls: TurnToolCallRecord[] = [];
      let abortedByUser = false;

      const model = resolvePiModel(input.modelConfig);
      const streamFn = createPiStreamFn(deps.llm, 'tutor');

      const generateLabParams = Type.Object({
        title: Type.String({ description: '课件标题' }),
        objective: Type.String({ description: '核心教学目标' }),
        prompt: Type.String({ description: '交互参数、步进控制与可视化细节要求' }),
      });
      const listTreeParams = Type.Object({
        subPath: Type.Optional(Type.String({ description: '可选子目录相对路径' })),
      });
      const getSymbolsParams = Type.Object({
        path: Type.String({ description: '相对工作区根目录的文件路径' }),
      });
      const readLinesParams = Type.Object({
        path: Type.String({ description: '相对文件路径' }),
        startLine: Type.Optional(Type.Number({ description: '起始行号（1-based）' })),
        endLine: Type.Optional(Type.Number({ description: '结束行号（1-based）' })),
      });
      const searchSourceParams = Type.Object({
        query: Type.String({ description: '搜索关键词' }),
      });

      const generateLabTool: AgentTool<typeof generateLabParams> = {
        name: 'generate_interactive_lab',
        label: '生成交互式实验课件',
        description:
          '通过独立模型子调用生成单文件自包含交互式 HTML/Canvas/SVG 实验课件，仅返回精简元数据。',
        parameters: generateLabParams,
        async execute(_toolCallId, params, signal) {
          const lab = await deps.labService.generateLab({
            sessionId,
            turnId,
            title: params.title,
            objective: params.objective,
            prompt: params.prompt,
            modelConfig: input.modelConfig,
            signal,
          });
          labState.current = lab;

          await deps.sseBus.publish(turnId, sessionId, {
            type: 'lab_generated',
            lab,
          });

          // 架构不变量：严禁将完整 HTML 写入主对话历史，只回传精简元数据
          const compactMetadata = {
            labId: lab.id,
            title: lab.title,
            objective: lab.objective,
            status: lab.status,
            note: '交互课件已生成并自动呈现在右侧动态舞台，请围绕该实验引导学习者操作。',
          };
          return {
            content: [{ type: 'text', text: JSON.stringify(compactMetadata) }],
            details: { labId: lab.id, title: lab.title },
          };
        },
      };

      const listTreeTool: AgentTool<typeof listTreeParams> = {
        name: 'list_source_tree',
        label: '浏览源码目录树',
        description: '列出当前绑定源码工作区的受控目录树（自动遵守 .gitignore 过滤）。',
        parameters: listTreeParams,
        async execute(_toolCallId, params) {
          if (!ctx.effectiveWorkspaceId) {
            throw new Error('当前会话尚未挂载任何源码工作区。');
          }
          const tree = await deps.sourceService.getDirectoryTree(
            ctx.effectiveWorkspaceId,
            params.subPath ?? '',
          );
          return {
            content: [{ type: 'text', text: JSON.stringify(tree) }],
            details: { workspaceId: ctx.effectiveWorkspaceId, count: tree.length },
          };
        },
      };

      const getSymbolsTool: AgentTool<typeof getSymbolsParams> = {
        name: 'get_file_symbols',
        label: '提取文件 AST 符号大纲',
        description: '使用 AST 提取源码文件的函数、类、接口与行号大纲（支持 Redis 缓存）。',
        parameters: getSymbolsParams,
        async execute(_toolCallId, params) {
          if (!ctx.effectiveWorkspaceId) {
            throw new Error('当前会话尚未挂载任何源码工作区。');
          }
          const outline = await deps.sourceService.getFileSymbols(
            ctx.effectiveWorkspaceId,
            params.path,
          );
          return {
            content: [{ type: 'text', text: JSON.stringify(outline) }],
            details: { path: outline.path, count: outline.symbols.length, cached: outline.cached },
          };
        },
      };

      const readLinesTool: AgentTool<typeof readLinesParams> = {
        name: 'read_source_lines',
        label: '按行号读取源码片段',
        description: '按 1-based 行号区间精准读取指定源码文件内容。',
        parameters: readLinesParams,
        async execute(_toolCallId, params) {
          if (!ctx.effectiveWorkspaceId) {
            throw new Error('当前会话尚未挂载任何源码工作区。');
          }
          const content = await deps.sourceService.readFileLines(
            ctx.effectiveWorkspaceId,
            params.path,
            params.startLine ?? 1,
            params.endLine,
          );
          return {
            content: [{ type: 'text', text: JSON.stringify(content) }],
            details: {
              path: content.path,
              startLine: content.startLine,
              endLine: content.endLine,
            },
          };
        },
      };

      const searchSourceTool: AgentTool<typeof searchSourceParams> = {
        name: 'search_source',
        label: '检索源码关键词',
        description: '在当前源码工作区允许访问的文件中搜索关键词并返回文件路径与行号。',
        parameters: searchSourceParams,
        async execute(_toolCallId, params) {
          if (!ctx.effectiveWorkspaceId) {
            throw new Error('当前会话尚未挂载任何源码工作区。');
          }
          const matches = await deps.sourceService.searchFiles(
            ctx.effectiveWorkspaceId,
            params.query,
          );
          return {
            content: [{ type: 'text', text: JSON.stringify(matches) }],
            details: { query: params.query, count: matches.length },
          };
        },
      };

      // 构造主 Pi Agent 工具集合：课件生成（独立 pi-ai 子调用）+ 4 个源码只读导航工具
      const tools: AgentTool<any>[] = [
        generateLabTool,
        listTreeTool,
        getSymbolsTool,
        readLinesTool,
        searchSourceTool,
      ];

      // 预拉取当前薄弱/待复习概念节点供 convertToLlm 注入个性化教学上下文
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
          tools,
          messages: hydrateHistoryToPiMessages(ctx.historyTurns),
        },
        // 核心架构钩子：每轮发往 LLM 前动态注入最新画布快照与薄弱概念上下文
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
          if (input.milestone) {
            contextLines.push(
              `[里程碑唤醒事件] kind=${input.milestone.kind}, summary=${input.milestone.summary}`,
            );
          }
          if (ctx.effectiveWorkspaceId) {
            contextLines.push(
              `[已挂载源码工作区] workspaceId=${ctx.effectiveWorkspaceId}（可调用 list_source_tree / get_file_symbols / read_source_lines / search_source）`,
            );
          }
          if (weakConceptSummary.length > 0) {
            contextLines.push(`[历史薄弱概念参考] ${weakConceptSummary.join('；')}`);
          }

          if (contextLines.length === 0 || standard.length === 0) {
            return standard;
          }

          // 将实时动态上下文附加到最后一条用户消息前，既不污染持久化记录又确保模型即时可见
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
            label: TOOL_LABELS[event.toolName] ?? `正在调用工具 ${event.toolName}...`,
          });
        } else if (event.type === 'tool_execution_end') {
          const summary =
            event.toolName === 'generate_interactive_lab' && labState.current
              ? `已生成交互课件「${labState.current.title}」`
              : event.isError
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
          await deps.sessionRepo
            .updateTurn(turnId, {
              content: accumulatedText,
              thinking: accumulatedThinking,
              status: 'aborted',
              toolCalls,
              labId: labState.current?.id ?? ctx.effectiveLabId,
            })
            .catch(() => null);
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
          await deps.sessionRepo
            .updateTurn(turnId, {
              content: accumulatedText,
              thinking: accumulatedThinking,
              status: 'error',
              toolCalls,
              labId: labState.current?.id ?? ctx.effectiveLabId,
            })
            .catch(() => null);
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

        const finalLabId = labState.current?.id ?? ctx.effectiveLabId;
        await deps.sessionRepo
          .updateTurn(turnId, {
            content: accumulatedText,
            thinking: accumulatedThinking,
            status: 'completed',
            toolCalls,
            labId: finalLabId,
          })
          .catch(() => null);

        await deps.sseBus.publish(turnId, sessionId, {
          type: 'turn_completed',
          turnId,
          text: accumulatedText,
          thinking: accumulatedThinking,
          labId: finalLabId,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await deps.sessionRepo
          .updateTurn(turnId, {
            content: accumulatedText,
            thinking: accumulatedThinking,
            status: abortedByUser ? 'aborted' : 'error',
            toolCalls,
            labId: labState.current?.id ?? ctx.effectiveLabId,
          })
          .catch(() => null);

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
