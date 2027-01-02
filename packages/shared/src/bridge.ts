import { z } from 'zod';
import { ThemeModeSchema } from './core.js';

/** TutorBridge 跨源消息协议固定标识 */
export const TUTOR_BRIDGE_PROTOCOL = 'warm-tutor.bridge' as const;
/** TutorBridge 协议当前版本号 */
export const TUTOR_BRIDGE_VERSION = 1 as const;

/** 交互课件主动唤醒私教的结构化教学里程碑类型 */
export const MilestoneKindSchema = z.enum([
  'lab_complete',
  'stuck',
  'repeated_mistake',
  'checkpoint',
]);
/** 教学里程碑事件分类 */
export type MilestoneKind = z.infer<typeof MilestoneKindSchema>;

/** 交互课件通过 syncState 上报的任意 JSON 结构化画布状态快照 */
export const BridgeSnapshotSchema = z.record(z.string(), z.unknown());
/** 交互课件画布状态快照类型 */
export type BridgeSnapshot = z.infer<typeof BridgeSnapshotSchema>;

const BridgeEnvelopeBaseSchema = z.object({
  /** 协议标识，必须严格等于 warm-tutor.bridge */
  protocol: z.literal(TUTOR_BRIDGE_PROTOCOL),
  /** 协议版本，用于兼容校验与丢弃非法版本 */
  version: z.literal(TUTOR_BRIDGE_VERSION),
  /** 每实例唯一随机信道令牌，防跨帧串扰与伪造 */
  channelToken: z.string().min(8),
});

/** 沙箱 DOM 就绪握手消息 Schema */
export const SandboxBridgeReadyMessageSchema = BridgeEnvelopeBaseSchema.extend({
  /** 沙箱初始化完成事件类型 */
  type: z.literal('bridge_ready'),
});

/** 沙箱高频静默状态同步消息 Schema（宿主端防抖聚合，不触发 LLM 调用） */
export const SandboxSyncStateMessageSchema = BridgeEnvelopeBaseSchema.extend({
  /** 静默状态同步事件类型 */
  type: z.literal('sync_state'),
  /** 触发本次同步的简短操作标签（最多 120 字符） */
  reason: z.string().max(120).optional(),
  /** 当前交互画布最新参数与实验进度快照 */
  snapshot: BridgeSnapshotSchema,
  /** 沙箱侧事件产生的 Unix 毫秒时间戳 */
  timestamp: z.number(),
});

/** 沙箱低频主动教学里程碑消息 Schema（用于触发私教即时点拨与证据记录） */
export const SandboxEmitMilestoneMessageSchema = BridgeEnvelopeBaseSchema.extend({
  /** 主动教学里程碑事件类型 */
  type: z.literal('emit_milestone'),
  /** 里程碑具体场景（通关 / 卡壳求助 / 连续答错 / 检查点） */
  kind: MilestoneKindSchema,
  /** 面向私教与学习者的结构化事件摘要（1~1000 字符） */
  summary: z.string().min(1).max(1000),
  /** 可选附带的当前画布状态快照 */
  snapshot: BridgeSnapshotSchema.optional(),
  /** 沙箱侧事件产生的 Unix 毫秒时间戳 */
  timestamp: z.number(),
});

/** 沙箱脚本运行时异常上报消息 Schema（供宿主记录课件运行时诊断；旧 Self-Healing 链路待 07 清理） */
export const SandboxRuntimeErrorMessageSchema = BridgeEnvelopeBaseSchema.extend({
  /** 运行时异常上报事件类型 */
  type: z.literal('runtime_error'),
  /** 捕获到的错误消息文本（最多 2000 字符） */
  message: z.string().min(1).max(2000),
  /** 发生异常的脚本行号（若浏览器提供） */
  line: z.number().int().optional(),
  /** 发生异常的脚本列号（若浏览器提供） */
  col: z.number().int().optional(),
  /** 错误调用堆栈文本（最多 8000 字符） */
  stack: z.string().max(8000).optional(),
  /** 异常捕获时的 Unix 毫秒时间戳 */
  timestamp: z.number(),
});

/** 沙箱发往宿主的所有合法 TutorBridge 消息联合 Schema */
export const SandboxToHostMessageSchema = z.discriminatedUnion('type', [
  SandboxBridgeReadyMessageSchema,
  SandboxSyncStateMessageSchema,
  SandboxEmitMilestoneMessageSchema,
  SandboxRuntimeErrorMessageSchema,
]);
/** 沙箱发往宿主的合法消息联合类型 */
export type SandboxToHostMessage = z.infer<typeof SandboxToHostMessageSchema>;
/** 沙箱静默状态同步消息类型 */
export type SandboxSyncStateMessage = z.infer<typeof SandboxSyncStateMessageSchema>;
/** 沙箱主动教学里程碑消息类型 */
export type SandboxEmitMilestoneMessage = z.infer<typeof SandboxEmitMilestoneMessageSchema>;
/** 沙箱运行时错误上报消息类型 */
export type SandboxRuntimeErrorMessage = z.infer<typeof SandboxRuntimeErrorMessageSchema>;

/** 宿主向沙箱推送明暗主题热更新的消息 Schema */
export const HostThemeChangeMessageSchema = BridgeEnvelopeBaseSchema.extend({
  /** 主题同步事件类型 */
  type: z.literal('theme_change'),
  /** 目标明暗主题模式 */
  theme: ThemeModeSchema,
  /** 需要同步写入沙箱根节点的 CSS 变量键值对 */
  cssVars: z.record(z.string(), z.string()),
});
/** 宿主主题热更新消息类型 */
export type HostThemeChangeMessage = z.infer<typeof HostThemeChangeMessageSchema>;

/**
 * 校验并解析来自沙箱 iframe 的跨源 postMessage 数据。
 * 协议、版本或信道令牌任一不匹配时静默返回 null。
 */
export function parseSandboxMessage(
  raw: unknown,
  expectedChannelToken: string,
): SandboxToHostMessage | null {
  const parsed = SandboxToHostMessageSchema.safeParse(raw);
  if (!parsed.success) return null;
  if (parsed.data.channelToken !== expectedChannelToken) return null;
  return parsed.data;
}
