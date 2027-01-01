import type {
  BridgeSnapshot,
  CreateTurnInput,
  LessonDocument,
  LessonSelectionQuote,
  TurnRecord,
} from '@warm-tutor/shared';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import type { Message, TextContent } from '@earendil-works/pi-ai';

/** 每轮发往 LLM 前通过 `convertToLlm` 临时注入的实时动态上下文 */
export interface TutorDynamicContext {
  /** 本轮用户提问或格式化后的里程碑提示文本 */
  userContent: string;
  /** 当前活跃交互课件的最新画布状态快照 */
  latestSnapshot: BridgeSnapshot | null;
  /** 当前会话已挂载交互课件的精简元数据摘要列表 */
  historyLabsSummary: string[];
  /** 当前操作实验所属的活教材章节标识 */
  sectionId?: string;
  /** 由沙箱里程碑主动唤醒时附带的里程碑载荷 */
  milestone?: CreateTurnInput['milestone'];
  /** 从本轮用户输入中提取的参考 URL 列表 */
  detectedUrls: string[];
  /** 当前会话持久化的主活教材文档（用于大纲与按需章节全文注入） */
  currentLesson: LessonDocument | null;
  /** 用户划词或选段落发起追问时附带的引用上下文 */
  selectionQuote?: LessonSelectionQuote;
}

/**
 * 将交互课件里程碑事件格式化为发送给私教模型的结构化提示文本。
 * @param input 里程碑载荷
 * @returns
 */
export function formatMilestonePrompt(input: NonNullable<CreateTurnInput['milestone']>): string {
  const kindLabel: Record<typeof input.kind, string> = {
    stuck: '卡壳求助',
    repeated_mistake: '连续答错',
    lab_complete: '实验通关',
    checkpoint: '关键检查点',
  };
  return `[交互课件里程碑 · ${kindLabel[input.kind]}] ${input.summary}`;
}

/**
 * 将 PostgreSQL 历史回合记录还原为 Pi 1.x Agent 所需的初始消息数组。
 * 跳过无正文的空助手回合，并将 `milestone` 回合映射为用户侧消息以维持对话轮次合法性。
 * @param turns 按时间正序排列的历史回合记录
 * @returns
 */
export function hydrateHistoryToPiMessages(turns: TurnRecord[]): Message[] {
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
 * 构造 Pi 1.x `convertToLlm` 钩子：在每次模型请求边界按需拼接实时上下文
 * （画布快照、已挂载实验摘要、里程碑、参考链接、活教材目录大纲、按需章节全文与划词引用），
 * 同时剥离 `toolResult.details` 中的领域大对象（如完整课件 HTML、活教材正文）防止污染主对话上下文，
 * 仅临时附加到最后一条用户消息副本前，绝不修改原始消息或污染持久化历史。
 * @param ctx 本轮实时动态上下文
 * @returns Pi 1.x `Agent` 使用的纯 `convertToLlm` 转换函数
 */
export function createTutorConvertToLlm(
  ctx: TutorDynamicContext,
): (agentMessages: AgentMessage[]) => Message[] {
  return (agentMessages) => {
    const standard: Message[] = [];
    for (const m of agentMessages) {
      if (m.role === 'system' || m.role === 'user' || m.role === 'assistant') {
        standard.push(m);
      } else if (m.role === 'toolResult') {
        // 剥离工具结果中的 details（含完整课件 HTML、活教材正文或 UI 元数据），仅保留精简 content
        standard.push({
          role: 'toolResult',
          toolCallId: m.toolCallId,
          toolName: m.toolName,
          content: m.content,
          isError: m.isError,
          timestamp: m.timestamp,
        });
      }
    }

    const contextLines: string[] = [];
    if (ctx.latestSnapshot) {
      contextLines.push(
        `[最新交互课件画布快照 syncState] ${ctx.sectionId ? `sectionId=${ctx.sectionId} ` : ''}${JSON.stringify(ctx.latestSnapshot)}`,
      );
    }
    if (ctx.historyLabsSummary.length > 0) {
      contextLines.push(`[当前会话已挂载实验] ${ctx.historyLabsSummary.join('；')}`);
    }
    if (ctx.milestone) {
      contextLines.push(
        `[里程碑唤醒事件] kind=${ctx.milestone.kind}${ctx.sectionId ? `, sectionId=${ctx.sectionId}` : ''}, summary=${ctx.milestone.summary}`,
      );
    }
    if (ctx.detectedUrls.length > 0) {
      contextLines.push(
        `[用户贴入的参考链接] ${ctx.detectedUrls.join(', ')}（可优先调用 fetch_webpage 抓取研读）`,
      );
    }

    // 上下文治理：默认仅注入活教材精简目录大纲；仅当划词引用或显式提及章节时按需注入该章节全文
    if (ctx.currentLesson && ctx.currentLesson.sections.length > 0) {
      const outline = ctx.currentLesson.sections.map((sec, idx) => {
        const firstLine =
          sec.markdown
            .split('\n')
            .map((l) => l.trim())
            .find((l) => l.length > 0)
            ?.slice(0, 60) ?? '';
        return `§${idx + 1} [${sec.sectionId}] ${sec.title} — ${firstLine}`;
      });
      contextLines.push(`[当前活教材大纲] 《${ctx.currentLesson.title}》\n${outline.join('\n')}`);

      const targetSectionIds = new Set<string>();
      if (ctx.selectionQuote?.sectionId) {
        targetSectionIds.add(ctx.selectionQuote.sectionId);
      }
      const lowerUser = ctx.userContent.toLowerCase();
      for (const sec of ctx.currentLesson.sections) {
        if (
          lowerUser.includes(sec.sectionId.toLowerCase()) ||
          ctx.userContent.includes(sec.title)
        ) {
          targetSectionIds.add(sec.sectionId);
        }
      }
      for (const targetId of targetSectionIds) {
        const targetSec = ctx.currentLesson.sections.find((s) => s.sectionId === targetId);
        if (targetSec) {
          contextLines.push(
            `[按需注入章节全文 · ${targetSec.sectionId} ${targetSec.title}]\n${targetSec.markdown}`,
          );
        }
      }
    }
    if (ctx.selectionQuote) {
      contextLines.push(
        `[用户划词引用 · ${ctx.selectionQuote.sectionTitle} (${ctx.selectionQuote.sectionId}) · 意图=${ctx.selectionQuote.intent}] "${ctx.selectionQuote.excerpt}"`,
      );
    }

    if (contextLines.length === 0 || standard.length === 0) {
      return standard;
    }

    // 将实时动态上下文附加到最后一条用户消息副本前，既不污染持久化记录又确保模型即时可见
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
  };
}
