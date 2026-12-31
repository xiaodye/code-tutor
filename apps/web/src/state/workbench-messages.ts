import type {
  DemoId,
  LessonChangeCard,
  LessonSelectionQuote,
  MilestoneKind,
  PublicModelConfig,
  ResearchStepRecord,
  SandboxEmitMilestoneMessage,
  TurnToolCallRecord,
} from '@code-tutor/shared';
import { getDemoDefinition } from '../demos/registry';

/** 左侧私教对话流中的单条消息记录 */
export interface ChatMessage {
  /** 消息在当前会话中的唯一标识 */
  id: string;
  /** 消息角色：私教回复、学习者提问或课件里程碑点拨 */
  role: 'tutor' | 'user' | 'milestone';
  /** 消息顶部的语义标签（如“苏格拉底引导”“里程碑点拨”） */
  tag?: string;
  /** 展示给学习者的正文内容 */
  text: string;
  /** 模型流式思考过程文本（可选） */
  thinking?: string;
  /** 当前正在执行或已完成的工具状态摘要列表 */
  toolCalls?: Array<TurnToolCallRecord & { running?: boolean }>;
  /** 本回合自主联网调研轨迹记录列表 */
  researchSteps?: ResearchStepRecord[];
  /** 本回合产生的活教材或实验变更定位卡列表 */
  changeCards?: LessonChangeCard[];
  /** 发起本回合时附带的活教材划词引用上下文 */
  selectionQuote?: LessonSelectionQuote | null;
  /** 本回合关联或生成的交互课件 UUID */
  labId?: string | null;
  /** 是否处于流式输出或被手动中断态 */
  status?: 'streaming' | 'completed' | 'aborted' | 'error';
  /** 面向 UI 展示的相对时间标签 */
  timestamp: string;
}

const MILESTONE_KIND_LABELS: Record<MilestoneKind, string> = {
  lab_complete: '实验通关',
  stuck: '卡壳求助',
  repeated_mistake: '错因诊断',
  checkpoint: '检查点',
};

/**
 * 将 TutorBridge 里程碑类型转换为面向学习者的短标签。
 * @param kind
 * @returns
 */
export function formatMilestoneLabel(kind: MilestoneKind | null): string {
  return kind ? MILESTONE_KIND_LABELS[kind] : '事件';
}

/**
 * 根据当前选中的内置只读示例生成初始苏格拉底引导消息列表。
 * @param demoId 内置精品演示课件 ID
 * @returns
 */
export function buildInitialMessages(demoId: DemoId): ChatMessage[] {
  const demo = getDemoDefinition(demoId);
  return [
    {
      id: `welcome-${demoId}`,
      role: 'tutor',
      tag: `苏格拉底引导 · ${demo.shortLabel}`,
      text: demo.initialTutorPrompt,
      timestamp: '刚刚',
    },
  ];
}

/**
 * 生成个人实时会话空白就绪态的引导消息。
 * @param config 当前已配置的模型信息
 * @param idSuffix 消息唯一后缀
 * @returns
 */
export function buildLiveWelcomeMessages(
  config: PublicModelConfig,
  idSuffix: string,
): ChatMessage[] {
  return [
    {
      id: `live-welcome-${idSuffix}`,
      role: 'tutor',
      tag: `Pi 实时私教 · ${config.provider}/${config.model}`,
      text: '告诉我你想深入理解的算法、数据结构或系统原理，我会通过苏格拉底式提问引导你，并在需要时生成交互式课件。',
      timestamp: '刚刚',
    },
  ];
}

/**
 * 在只读内置示例会话中将沙箱里程碑事件转换为结构化苏格拉底引导回复。
 * @param demoId 当前选中的演示课件 ID
 * @param msg 沙箱上报的里程碑消息
 * @returns
 */
export function buildDemoMilestoneReply(
  demoId: DemoId,
  msg: SandboxEmitMilestoneMessage,
): { tag: string; text: string } {
  const demo = getDemoDefinition(demoId);
  const customReply = demo.milestoneReplies[msg.kind];

  const metaByKind: Record<SandboxEmitMilestoneMessage['kind'], { tag: string; fallback: string }> =
    {
      stuck: {
        tag: '里程碑点拨 · 卡壳求助',
        fallback: `我看到你在实验中发起了求助：「${msg.summary}」。先别急着看结论——试着对比当前画布状态里的关键变量，想想如果只改动其中一个条件，下一步会发生什么变化？`,
      },
      repeated_mistake: {
        tag: '里程碑点拨 · 错因诊断',
        fallback: `注意到这里连续出现了偏差：「${msg.summary}」。让我们放慢节奏，回到这一步的前置不变量重新检查一次。`,
      },
      lab_complete: {
        tag: '里程碑复盘 · 实验通关',
        fallback: `已完成「${msg.summary}」。可以试着改变初始参数再推演一轮，用自己的话总结刚才观察到的核心规律。`,
      },
      checkpoint: {
        tag: '里程碑记录 · 检查点',
        fallback: `已记录关键实验节点：「${msg.summary}」。欢迎继续探索。`,
      },
    };

  const meta = metaByKind[msg.kind];
  return { tag: meta.tag, text: customReply ?? meta.fallback };
}
