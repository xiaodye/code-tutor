import type {
  BridgeSnapshot,
  CreateTurnInput,
  InteractiveLab,
  LessonChangeCard,
  LessonCitation,
  LessonDocument,
  LessonSection,
  LlmStreamPort,
  ResearchStepRecord,
  TurnRecord,
  TurnToolCallRecord,
} from '@code-tutor/shared';
import { Agent, type AgentTool } from '@mariozechner/pi-agent-core';
import { Type, type Message, type TextContent } from '@mariozechner/pi-ai';
import { resolvePiModel } from '../agent/pi-model-factory.js';
import { createPiStreamFn } from '../agent/pi-stream-adapter.js';
import type { SseEventBus } from '../redis/sse-bus.js';
import type { LessonRepository } from '../repositories/lesson.repository.js';
import type { createMemoryRepository } from '../repositories/memory.repository.js';
import {
  SessionNotFoundError,
  type SessionRepository,
} from '../repositories/session.repository.js';
import type { LabService } from './lab.service.js';
import type { LedgerService } from './ledger.service.js';
import { extractUrlsFromText, type ResearchService } from './research.service.js';

const SOCRATIC_SYSTEM_PROMPT = `你是 CodeTutor 通用全学科研究型活教材私教（覆盖编程/CS、数学、物理、化学、金融/经济、人文社科等）。
核心工作原则：
1. **过程与结果严格分流铁律**：所有系统性讲解、公式推导、完整代码、数据对比表格与参考来源引用，一律通过 \`create_living_textbook\` 等活教材工具写入右侧活教材；左侧对话正文仅输出 2~4 句口语化直觉点拨与启发式提问，严禁在聊天流中重复复述教材大段正文。
2. **先调研后备课**：遇到新技术、近期概念、论文细节或用户直接贴入的 URL 时，先调用 \`web_search\` / \`fetch_webpage\` 核验权威来源，再在活教材正文中标注行内角标 \`[1]\`、\`[2]\` 并附 \`citations\` 参考来源清单。
3. **首轮一步到位 + 核心交互实验**：首次讲解一个新主题时，一次性调用 \`create_living_textbook\` 输出结构清晰的多章节初版教材，并在最适合动手验证的章节声明 \`lab\` 占位锚点（后台将通过独立子调用异步生成交互课件，不会污染主对话上下文）。
4. **苏格拉底式陪伴**：零碎名词确认、临时追问与反问留在左侧对话中简短回应；若上下文附带交互课件快照或里程碑事件，结合当前参数精准点拨。`;

const TOOL_LABELS: Record<string, string> = {
  generate_interactive_lab: '正在生成交互式实验课件...',
  create_interactive_lab: '正在构建新章节交互实验...',
  update_interactive_lab: '正在原地增量迭代交互实验...',
  create_living_textbook: '正在编写活教材...',
  patch_living_textbook: '正在局部修订活教材...',
  web_search: '正在自主联网检索资料...',
  fetch_webpage: '正在精读目标网页正文...',
};

/** 创建 Pi 私教流式对话编排服务所需依赖 */
export interface TutorServiceDependencies {
  /** 会话与回合 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
  /** 可选活教材文档与修订快照仓储 */
  lessonRepo?: LessonRepository;
  /** 可选细粒度 Token 观测账本服务 */
  ledgerService?: LedgerService;
  /** 知识图谱仓储（用于在 convertToLlm 钩子中召回薄弱概念上下文） */
  memoryRepo: ReturnType<typeof createMemoryRepository>;
  /** 独立课件生成与自修复服务 */
  labService: LabService;
  /** 可选自主联网调研服务（SearXNG 搜索 + SSRF 安全网页抓取） */
  researchService?: ResearchService;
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
 * @param deps 仓储、课件服务、SSE 总线与最外层 LLM 接缝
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

      // 异步执行 Pi Agent，保证 HTTP 路由可立即挂接 SSE 流读取并支持随时中断与重连
      const historyLabsSummary = detail.labs.map(
        (lab) =>
          `labId=${lab.id} sectionId=${lab.sectionId} title="${lab.title}" v${lab.version} status=${lab.status}`,
      );
      void this.executeAgentTurn({
        sessionId,
        turnId,
        userTurnId: userTurn.id,
        historyTurns: detail.turns,
        historyLabsSummary,
        userContent,
        input,
        latestSnapshot,
        effectiveLabId,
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
      historyLabsSummary: string[];
      userContent: string;
      input: CreateTurnInput;
      latestSnapshot: BridgeSnapshot | null;
      effectiveLabId: string | null;
    }): Promise<void> {
      const { sessionId, turnId, userTurnId, input } = ctx;
      let accumulatedText = '';
      let accumulatedThinking = '';
      const labState: { current: InteractiveLab | null } = { current: null };
      const lessonState: { current: LessonDocument | null } = { current: null };
      const toolCalls: TurnToolCallRecord[] = [];
      const researchSteps: ResearchStepRecord[] = [];
      const changeCards: LessonChangeCard[] = [];
      const backgroundLabTasks: Array<Promise<void>> = [];
      const turnAbortController = new AbortController();
      const turnStartMs = performance.now();
      let lessonActionScene: 'tutor' | 'lesson_create' | 'lesson_patch' = 'tutor';
      let abortedByUser = false;

      const emitChangeCard = async (card: LessonChangeCard) => {
        changeCards.push(card);
        await deps.sseBus.publish(turnId, sessionId, {
          type: 'lesson_change_card',
          card,
        });
      };

      const upsertResearchStep = async (step: ResearchStepRecord) => {
        const idx = researchSteps.findIndex((item) => item.stepId === step.stepId);
        if (idx >= 0) {
          researchSteps[idx] = step;
        } else {
          researchSteps.push(step);
        }
        await deps.sseBus.publish(turnId, sessionId, {
          type: 'research_step',
          step,
        });
      };

      const model = resolvePiModel(input.modelConfig);
      const streamFn = createPiStreamFn(deps.llm, 'tutor');

      const generateLabParams = Type.Object({
        title: Type.String({ description: '课件标题' }),
        objective: Type.String({ description: '核心教学目标' }),
        prompt: Type.String({ description: '交互参数、步进控制与可视化细节要求' }),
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

      // 构造主 Pi Agent 工具集合：交互课件生成/迭代 + 活教材构建/修订 + 零额外 Key 自主联网调研工具
      const createInteractiveLabParams = Type.Object({
        sectionId: Type.String({ description: '锚定在活教材中的目标章节 sectionId' }),
        title: Type.String({ description: '实验标题' }),
        objective: Type.String({ description: '实验教学目标摘要' }),
        prompt: Type.String({ description: '交互参数、动态图表、模拟器或测验详细要求' }),
      });

      const createInteractiveLabTool: AgentTool<typeof createInteractiveLabParams> = {
        name: 'create_interactive_lab',
        label: '在章节中新增交互实验',
        description:
          '在活教材指定章节下新增一个轻量实验入口卡，并在后台通过独立模型子调用异步生成交互课件（严禁将 HTML 写入主对话）。',
        parameters: createInteractiveLabParams,
        async execute(toolCallId, params, signal) {
          const placeholder = await deps.labService.createLabPlaceholder({
            sessionId,
            turnId,
            sectionId: params.sectionId,
            title: params.title,
            objective: params.objective,
            prompt: params.prompt,
          });
          labState.current = placeholder;

          await deps.sseBus.publish(turnId, sessionId, {
            type: 'lab_placeholder_created',
            lab: placeholder,
          });

          const combinedSignal = signal
            ? AbortSignal.any([signal, turnAbortController.signal])
            : turnAbortController.signal;

          const task = deps.labService
            .populateLabPlaceholder(placeholder.id, {
              title: params.title,
              objective: params.objective,
              prompt: params.prompt,
              modelConfig: input.modelConfig,
              signal: combinedSignal,
            })
            .then(async (readyLab) => {
              labState.current = readyLab;
              await deps.sseBus.publish(turnId, sessionId, {
                type: 'lab_generated',
                lab: readyLab,
              });
              await emitChangeCard({
                cardId: `card-${toolCallId}-new-lab`,
                targetType: 'lab',
                sectionId: readyLab.sectionId,
                labId: readyLab.id,
                version: readyLab.version,
                summary: `已在 §${readyLab.sectionId} 新增实验「${readyLab.title}」`,
                changeKind: 'created',
              });
            })
            .catch(async (err) => {
              if (combinedSignal.aborted) return;
              const reason = err instanceof Error ? err.message : String(err);
              await deps.sseBus.publish(turnId, sessionId, {
                type: 'lab_healing_status',
                labId: placeholder.id,
                status: 'failed',
                attempt: 0,
                maxAttempts: 2,
                circuitBroken: false,
                message: `交互实验后台构建失败：${reason}`,
              });
            });
          backgroundLabTasks.push(task);

          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  labId: placeholder.id,
                  sectionId: placeholder.sectionId,
                  title: placeholder.title,
                  status: 'generating',
                  note: '实验骨架占位已插入目标章节，后台独立子调用正在生成。请在对话中用 1~2 句告知用户即可，严禁输出 HTML。',
                }),
              },
            ],
            details: { labId: placeholder.id, sectionId: placeholder.sectionId },
          };
        },
      };

      const updateInteractiveLabParams = Type.Object({
        labId: Type.Optional(
          Type.String({ description: '目标交互课件 UUID（省略时默认当前活跃实验）' }),
        ),
        instruction: Type.String({
          description: '对现有实验的具体增量改动要求（如新增滑块、对比模式、测验）',
        }),
        summary: Type.String({ description: '面向学习者的简短版本变更说明' }),
      });

      const updateInteractiveLabTool: AgentTool<typeof updateInteractiveLabParams> = {
        name: 'update_interactive_lab',
        label: '原地增量迭代交互实验',
        description:
          '通过独立模型子调用基于当前实验 HTML 与改动指令生成 v(N+1) 并热替换沙箱，保留历史快照供回退，严禁将 HTML 写入主对话。',
        parameters: updateInteractiveLabParams,
        async execute(toolCallId, params, signal) {
          const targetLabId = params.labId ?? ctx.effectiveLabId ?? labState.current?.id;
          if (!targetLabId) {
            throw new Error('当前会话尚无可迭代的交互课件，请先调用 create_interactive_lab 创建。');
          }
          const updated = await deps.labService.iterateLab({
            labId: targetLabId,
            turnId,
            instruction: params.instruction,
            summary: params.summary,
            modelConfig: input.modelConfig,
            signal,
          });
          labState.current = updated;

          await deps.sseBus.publish(turnId, sessionId, {
            type: 'lab_updated',
            lab: updated,
            summary: params.summary,
          });
          await emitChangeCard({
            cardId: `card-${toolCallId}-upd-lab`,
            targetType: 'lab',
            sectionId: updated.sectionId,
            labId: updated.id,
            version: updated.version,
            summary: `${params.summary}（v${updated.version}）`,
            changeKind: 'updated',
          });

          // 严禁把完整 HTML 回传主对话上下文，仅返回精简版本元数据
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  labId: updated.id,
                  version: updated.version,
                  title: updated.title,
                  sectionId: updated.sectionId,
                  summary: params.summary,
                  note: '交互实验已原地迭代并热替换，历史版本已保留可随时回退。请在对话中仅用 2 句引导体验改动。',
                }),
              },
            ],
            details: { labId: updated.id, version: updated.version },
          };
        },
      };

      const tools: AgentTool<any>[] = [
        generateLabTool,
        createInteractiveLabTool,
        updateInteractiveLabTool,
      ];

      if (deps.lessonRepo) {
        const lessonRepo = deps.lessonRepo;
        const createLessonParams = Type.Object({
          title: Type.String({ description: '活教材主标题' }),
          subtitle: Type.Optional(Type.String({ description: '导读副标题' })),
          discipline: Type.Optional(
            Type.String({ description: '学科分类，如“物理学”“金融学”“分布式系统”' }),
          ),
          sections: Type.Array(
            Type.Object({
              sectionId: Type.String({ description: '稳定唯一的章节 ID（kebab-case）' }),
              title: Type.String({ description: '章节标题' }),
              level: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(3)])),
              markdown: Type.String({
                description: '章节 Markdown 正文（可含公式、代码块、Mermaid 与 [n] 角标）',
              }),
            }),
            { minItems: 1 },
          ),
          citations: Type.Optional(
            Type.Array(
              Type.Object({
                index: Type.Number({ minimum: 1 }),
                title: Type.String(),
                url: Type.String(),
                domain: Type.String(),
                snippet: Type.Optional(Type.String()),
              }),
            ),
          ),
          lab: Type.Optional(
            Type.Object({
              sectionId: Type.String({ description: '锚定实验的目标章节 sectionId' }),
              title: Type.String({ description: '交互实验标题' }),
              objective: Type.String({ description: '实验教学目标摘要' }),
              prompt: Type.String({ description: '独立子调用生成 HTML 交互实验的详细要求' }),
            }),
          ),
        });

        const createLessonTool: AgentTool<typeof createLessonParams> = {
          name: 'create_living_textbook',
          label: '生成活教材',
          description:
            '首轮一次性在右侧舞台流式写入完整多章节活教材，并可选声明 1 个核心交互实验占位（后台异步独立生成）。严禁将大段教材正文复述到左侧对话中。',
          parameters: createLessonParams,
          async execute(toolCallId, params, signal) {
            const normalizedSections: LessonSection[] = params.sections.map((sec) => ({
              sectionId: sec.sectionId,
              title: sec.title,
              level: sec.level ?? 2,
              markdown: sec.markdown,
            }));
            const normalizedCitations: LessonCitation[] = (params.citations ?? []).map((cit) => ({
              index: Math.max(1, Math.round(cit.index)),
              title: cit.title,
              url: cit.url,
              domain: cit.domain,
              ...(cit.snippet ? { snippet: cit.snippet } : {}),
            }));

            // 1. 先发送元数据与逐段流式增量，让学习者无需等待实验构建即可立刻开读
            await deps.sseBus.publish(turnId, sessionId, {
              type: 'lesson_stream_delta',
              delta: {
                title: params.title,
                ...(params.discipline ? { discipline: params.discipline } : {}),
                ...(params.subtitle ? { subtitle: params.subtitle } : {}),
                status: 'streaming',
              },
            });

            for (let i = 0; i < normalizedSections.length; i += 1) {
              if (signal?.aborted || turnAbortController.signal.aborted) break;
              const sec = normalizedSections[i];
              if (!sec) continue;
              await deps.sseBus.publish(turnId, sessionId, {
                type: 'lesson_stream_delta',
                delta: {
                  sectionIndex: i,
                  sectionId: sec.sectionId,
                  sectionTitle: sec.title,
                  markdownDelta: sec.markdown,
                  status: 'streaming',
                },
              });
            }

            // 2. 持久化初版活教材与 v1 修订快照（即便后续实验被中止也完整保留已生成教材）
            const affectedSectionIds = normalizedSections.map((s) => s.sectionId);
            const saved = await lessonRepo.saveLessonWithRevision({
              sessionId,
              turnId,
              title: params.title,
              subtitle: params.subtitle ?? null,
              discipline: params.discipline ?? null,
              sections: normalizedSections,
              citations: normalizedCitations,
              summary: `已生成初版活教材《${params.title}》（${normalizedSections.length} 个章节）`,
              affectedSectionIds,
              changeKind: 'created',
              status: 'ready',
            });
            lessonState.current = saved.lesson;
            lessonActionScene = 'lesson_create';

            await deps.sseBus.publish(turnId, sessionId, {
              type: 'lesson_updated',
              lesson: saved.lesson,
              affectedSectionIds,
              changeKind: 'created',
              summary: saved.revision.summary,
            });

            await emitChangeCard({
              cardId: `card-${toolCallId}-lesson`,
              targetType: 'lesson',
              sectionId: normalizedSections[0]?.sectionId,
              sectionTitle: normalizedSections[0]?.title,
              version: saved.lesson.version,
              summary: saved.revision.summary,
              changeKind: 'created',
            });

            // 3. 若声明了核心交互实验，立即创建 generating 占位骨架卡并在后台启动独立 pi-ai 子调用
            let placeholderLabId: string | null = null;
            if (params.lab && !signal?.aborted && !turnAbortController.signal.aborted) {
              const placeholder = await deps.labService.createLabPlaceholder({
                sessionId,
                turnId,
                sectionId: params.lab.sectionId,
                title: params.lab.title,
                objective: params.lab.objective,
                prompt: params.lab.prompt,
              });
              placeholderLabId = placeholder.id;
              labState.current = placeholder;

              await deps.sseBus.publish(turnId, sessionId, {
                type: 'lab_placeholder_created',
                lab: placeholder,
              });

              const labSpec = params.lab;
              const combinedSignal = signal
                ? AbortSignal.any([signal, turnAbortController.signal])
                : turnAbortController.signal;

              const task = deps.labService
                .populateLabPlaceholder(placeholder.id, {
                  title: labSpec.title,
                  objective: labSpec.objective,
                  prompt: labSpec.prompt,
                  modelConfig: input.modelConfig,
                  signal: combinedSignal,
                })
                .then(async (readyLab) => {
                  labState.current = readyLab;
                  await deps.sseBus.publish(turnId, sessionId, {
                    type: 'lab_generated',
                    lab: readyLab,
                  });
                  await emitChangeCard({
                    cardId: `card-${toolCallId}-lab`,
                    targetType: 'lab',
                    sectionId: readyLab.sectionId,
                    labId: readyLab.id,
                    version: readyLab.version,
                    summary: `交互实验「${readyLab.title}」已构建就绪`,
                    changeKind: 'created',
                  });
                })
                .catch(async (err) => {
                  if (combinedSignal.aborted) return;
                  const reason = err instanceof Error ? err.message : String(err);
                  await deps.sseBus.publish(turnId, sessionId, {
                    type: 'lab_healing_status',
                    labId: placeholder.id,
                    status: 'failed',
                    attempt: 0,
                    maxAttempts: 2,
                    circuitBroken: false,
                    message: `交互实验后台构建失败：${reason}`,
                  });
                });

              backgroundLabTasks.push(task);
            }

            // 严格分流提醒：只回传精简元信息，严禁把整篇正文或 HTML 塞回对话
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    lessonId: saved.lesson.id,
                    version: saved.lesson.version,
                    sectionCount: normalizedSections.length,
                    labId: placeholderLabId,
                    note: '已在右侧活教材完成初版写入（实验已在后台异步构建）。请在左侧对话正文仅输出 2~4 句口语化直觉点拨与启发问题，严禁复述教材大段正文！',
                  }),
                },
              ],
              details: {
                lessonId: saved.lesson.id,
                version: saved.lesson.version,
                labId: placeholderLabId,
              },
            };
          },
        };

        tools.push(createLessonTool);

        const patchLessonParams = Type.Object({
          operation: Type.Union([
            Type.Literal('update_section'),
            Type.Literal('insert_section'),
            Type.Literal('append_to_section'),
            Type.Literal('remove_section'),
          ]),
          sectionId: Type.String({ description: '目标章节稳定 sectionId' }),
          afterSectionId: Type.Optional(
            Type.String({ description: 'insert_section 时指定插入在哪个章节之后' }),
          ),
          title: Type.Optional(Type.String({ description: '修订或新建章节标题' })),
          level: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(3)])),
          markdown: Type.Optional(
            Type.String({ description: '修订后完整章节正文，或 append_to_section 追加片段' }),
          ),
          citations: Type.Optional(
            Type.Array(
              Type.Object({
                index: Type.Number({ minimum: 1 }),
                title: Type.String(),
                url: Type.String(),
                domain: Type.String(),
                snippet: Type.Optional(Type.String()),
              }),
            ),
          ),
          summary: Type.String({ description: '面向学习者的简短局部修改摘要' }),
        });

        const patchLessonTool: AgentTool<typeof patchLessonParams> = {
          name: 'patch_living_textbook',
          label: '局部修订活教材',
          description:
            '按章节 sectionId 精准局部编辑现有活教材（严禁无故覆写未涉及章节），自动保存修订快照并增量合并引用。',
          parameters: patchLessonParams,
          async execute(toolCallId, params) {
            const patched = await lessonRepo.patchLesson({
              sessionId,
              turnId,
              operation: params.operation,
              sectionId: params.sectionId,
              afterSectionId: params.afterSectionId,
              title: params.title,
              level: params.level,
              markdown: params.markdown,
              citations: params.citations?.map((c) => ({
                index: Math.max(1, Math.round(c.index)),
                title: c.title,
                url: c.url,
                domain: c.domain,
                ...(c.snippet ? { snippet: c.snippet } : {}),
              })),
              summary: params.summary,
            });
            lessonState.current = patched.lesson;
            lessonActionScene = 'lesson_patch';

            await deps.sseBus.publish(turnId, sessionId, {
              type: 'lesson_updated',
              lesson: patched.lesson,
              affectedSectionIds: patched.affectedSectionIds,
              changeKind: patched.changeKind,
              summary: params.summary,
            });

            const targetSection = patched.lesson.sections.find(
              (s) => s.sectionId === params.sectionId,
            );
            await emitChangeCard({
              cardId: `card-${toolCallId}-patch`,
              targetType: 'lesson',
              sectionId: targetSection?.sectionId ?? patched.affectedSectionIds[0],
              sectionTitle: targetSection?.title,
              version: patched.lesson.version,
              summary: params.summary,
              changeKind: patched.changeKind,
            });

            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    lessonId: patched.lesson.id,
                    version: patched.lesson.version,
                    operation: params.operation,
                    affectedSectionIds: patched.affectedSectionIds,
                    note: '已在右侧活教材完成局部修订并保留撤销快照。请在左侧对话仅输出 2~3 句口语化解释，勿复述整段正文！',
                  }),
                },
              ],
              details: {
                lessonId: patched.lesson.id,
                version: patched.lesson.version,
                operation: params.operation,
              },
            };
          },
        };

        tools.push(patchLessonTool);
      }

      if (deps.researchService) {
        const research = deps.researchService;

        const webSearchParams = Type.Object({
          query: Type.String({ description: '精炼的检索关键词' }),
          maxResults: Type.Optional(
            Type.Number({ description: '返回结果数量上限（1~8）', minimum: 1, maximum: 8 }),
          ),
        });
        const webSearchTool: AgentTool<typeof webSearchParams> = {
          name: 'web_search',
          label: '联网搜索',
          description:
            '通过本地自托管 SearXNG 执行联网检索，返回去重后的标题、URL 与精简摘要。不可用时返回软失败提示。',
          parameters: webSearchParams,
          async execute(toolCallId, params, signal) {
            await upsertResearchStep({
              stepId: toolCallId,
              kind: 'search',
              queryOrUrl: params.query,
              status: 'running',
            });
            const result = await research.webSearch(params.query, {
              maxResults: params.maxResults,
              signal,
            });
            await upsertResearchStep({
              stepId: toolCallId,
              kind: 'search',
              queryOrUrl: params.query,
              status: result.ok ? 'done' : 'skipped',
              resultCount: result.results.length,
              note: result.ok ? `找到 ${result.results.length} 条结果` : result.error,
            });
            return {
              content: [{ type: 'text', text: JSON.stringify(result) }],
              details: { ok: result.ok, count: result.results.length },
            };
          },
        };

        const fetchWebpageParams = Type.Object({
          url: Type.String({ description: '需要精读的 HTTP/HTTPS 网页地址' }),
        });
        const fetchWebpageTool: AgentTool<typeof fetchWebpageParams> = {
          name: 'fetch_webpage',
          label: '抓取网页正文',
          description:
            '安全抓取公网 HTTP/HTTPS 网页正文并清洗为紧凑 Markdown/纯文本。遇到内网拦截、超时或反爬返回软失败。',
          parameters: fetchWebpageParams,
          async execute(toolCallId, params, signal) {
            let domain = params.url;
            try {
              domain = new URL(params.url).hostname.replace(/^www\./, '');
            } catch {
              // 保留原始文本用于展示
            }
            await upsertResearchStep({
              stepId: toolCallId,
              kind: 'fetch',
              queryOrUrl: params.url,
              domain,
              status: 'running',
            });
            const result = await research.fetchWebpage(params.url, { signal });
            await upsertResearchStep({
              stepId: toolCallId,
              kind: 'fetch',
              queryOrUrl: result.url,
              domain: result.domain || domain,
              title: result.title || undefined,
              status: result.ok ? 'done' : 'skipped',
              note: result.ok
                ? result.truncated
                  ? '已提取正文摘要（已截断）'
                  : '已提取正文'
                : result.error,
            });
            return {
              content: [{ type: 'text', text: JSON.stringify(result) }],
              details: { ok: result.ok, domain: result.domain },
            };
          },
        };

        tools.push(webSearchTool, fetchWebpageTool);
      }

      const detectedUrls = extractUrlsFromText(ctx.userContent);

      // 预拉取当前薄弱/待复习概念节点与当前活教材大纲供 convertToLlm 按需注入
      const [weakConceptSummary, currentLesson] = await Promise.all([
        deps.memoryRepo
          .listGraph()
          .then((graph) =>
            graph.nodes
              .filter((node) => node.mastery === 'red')
              .slice(0, 5)
              .map((node) => `${node.title}(${node.slug}): ${node.notes || '待巩固'}`),
          )
          .catch(() => [] as string[]),
        deps.lessonRepo
          ? deps.lessonRepo.getBySessionId(sessionId).catch(() => null)
          : Promise.resolve(null),
      ]);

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
              `[最新交互课件画布快照 syncState] ${ctx.input.sectionId ? `sectionId=${ctx.input.sectionId} ` : ''}${JSON.stringify(ctx.latestSnapshot)}`,
            );
          }
          if (ctx.historyLabsSummary.length > 0) {
            contextLines.push(`[当前会话已挂载实验] ${ctx.historyLabsSummary.join('；')}`);
          }
          if (input.milestone) {
            contextLines.push(
              `[里程碑唤醒事件] kind=${input.milestone.kind}${ctx.input.sectionId ? `, sectionId=${ctx.input.sectionId}` : ''}, summary=${input.milestone.summary}`,
            );
          }
          if (weakConceptSummary.length > 0) {
            contextLines.push(`[历史薄弱概念参考] ${weakConceptSummary.join('；')}`);
          }
          if (detectedUrls.length > 0) {
            contextLines.push(
              `[用户贴入的参考链接] ${detectedUrls.join(', ')}（可优先调用 fetch_webpage 抓取研读）`,
            );
          }
          // 上下文治理：默认仅注入活教材精简目录大纲；仅当划词引用或显式提及章节时按需注入该章节全文
          if (currentLesson && currentLesson.sections.length > 0) {
            const outline = currentLesson.sections.map((sec, idx) => {
              const firstLine =
                sec.markdown
                  .split('\n')
                  .map((l) => l.trim())
                  .find((l) => l.length > 0)
                  ?.slice(0, 60) ?? '';
              return `§${idx + 1} [${sec.sectionId}] ${sec.title} — ${firstLine}`;
            });
            contextLines.push(
              `[当前活教材大纲 v${currentLesson.version}] 《${currentLesson.title}》\n${outline.join('\n')}`,
            );

            const targetSectionIds = new Set<string>();
            if (input.selectionQuote?.sectionId) {
              targetSectionIds.add(input.selectionQuote.sectionId);
            }
            const lowerUser = ctx.userContent.toLowerCase();
            for (const sec of currentLesson.sections) {
              if (
                lowerUser.includes(sec.sectionId.toLowerCase()) ||
                ctx.userContent.includes(sec.title)
              ) {
                targetSectionIds.add(sec.sectionId);
              }
            }
            for (const targetId of targetSectionIds) {
              const targetSec = currentLesson.sections.find((s) => s.sectionId === targetId);
              if (targetSec) {
                contextLines.push(
                  `[按需注入章节全文 · ${targetSec.sectionId} ${targetSec.title}]\n${targetSec.markdown}`,
                );
              }
            }
          }
          if (input.selectionQuote) {
            contextLines.push(
              `[用户划词引用 · ${input.selectionQuote.sectionTitle} (${input.selectionQuote.sectionId}) · 意图=${input.selectionQuote.intent}] "${input.selectionQuote.excerpt}"`,
            );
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
          turnAbortController.abort();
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
          const matchingStep = researchSteps.find((s) => s.stepId === event.toolCallId);
          const summary =
            event.toolName === 'generate_interactive_lab' && labState.current
              ? `已生成交互课件「${labState.current.title}」`
              : event.toolName === 'create_interactive_lab' && labState.current
                ? `已新增实验「${labState.current.title}」`
                : event.toolName === 'update_interactive_lab' && labState.current
                  ? `已迭代实验「${labState.current.title}」→ v${labState.current.version}`
                  : event.toolName === 'create_living_textbook' && lessonState.current
                    ? `已生成活教材《${lessonState.current.title}》（${lessonState.current.sections.length} 章）`
                    : event.toolName === 'patch_living_textbook' && lessonState.current
                      ? `已局部修订活教材（v${lessonState.current.version}）`
                      : event.toolName === 'web_search' && matchingStep
                        ? matchingStep.status === 'done'
                          ? `检索完成：${matchingStep.queryOrUrl}（${matchingStep.resultCount ?? 0} 条）`
                          : `检索已降级：${matchingStep.queryOrUrl}`
                        : event.toolName === 'fetch_webpage' && matchingStep
                          ? matchingStep.status === 'done'
                            ? `已研读：${matchingStep.title ?? matchingStep.domain ?? matchingStep.queryOrUrl}`
                            : `跳过来源：${matchingStep.domain ?? matchingStep.queryOrUrl}`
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

      const persistTurnUpdate = (
        status: 'completed' | 'aborted' | 'error',
        labId: string | null = labState.current?.id ?? ctx.effectiveLabId,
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
          await persistTurnUpdate('aborted');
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
          await persistTurnUpdate('error');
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
            if (deps.ledgerService) {
              await deps.ledgerService
                .record({
                  sessionId,
                  turnId,
                  scene: lessonActionScene,
                  model: input.modelConfig.model,
                  inputTokens,
                  outputTokens,
                  durationMs: Math.round(performance.now() - turnStartMs),
                })
                .catch(() => {});
            }
          }
        }

        // 等待后台异步独立子调用完成（中止时立即级联取消并保留已生成活教材）
        if (backgroundLabTasks.length > 0 && !abortedByUser) {
          await Promise.allSettled(backgroundLabTasks);
        }

        const finalLabId = labState.current?.id ?? ctx.effectiveLabId;
        await persistTurnUpdate('completed', finalLabId);

        await deps.sseBus.publish(turnId, sessionId, {
          type: 'turn_completed',
          turnId,
          text: accumulatedText,
          thinking: accumulatedThinking,
          labId: finalLabId,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await persistTurnUpdate(abortedByUser ? 'aborted' : 'error');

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
