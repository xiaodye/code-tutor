import { z } from 'zod';
import { ThemeModeSchema } from './core.js';

export const TUTOR_BRIDGE_PROTOCOL = 'codetutor.bridge' as const;
export const TUTOR_BRIDGE_VERSION = 1 as const;

export const MilestoneKindSchema = z.enum([
  'lab_complete',
  'stuck',
  'repeated_mistake',
  'checkpoint',
]);
export type MilestoneKind = z.infer<typeof MilestoneKindSchema>;

export const BridgeSnapshotSchema = z.record(z.string(), z.unknown());
export type BridgeSnapshot = z.infer<typeof BridgeSnapshotSchema>;

const BridgeEnvelopeBaseSchema = z.object({
  protocol: z.literal(TUTOR_BRIDGE_PROTOCOL),
  version: z.literal(TUTOR_BRIDGE_VERSION),
  channelToken: z.string().min(8),
});

export const SandboxBridgeReadyMessageSchema = BridgeEnvelopeBaseSchema.extend({
  type: z.literal('bridge_ready'),
});

export const SandboxSyncStateMessageSchema = BridgeEnvelopeBaseSchema.extend({
  type: z.literal('sync_state'),
  reason: z.string().max(120).optional(),
  snapshot: BridgeSnapshotSchema,
  timestamp: z.number(),
});

export const SandboxEmitMilestoneMessageSchema = BridgeEnvelopeBaseSchema.extend({
  type: z.literal('emit_milestone'),
  kind: MilestoneKindSchema,
  summary: z.string().min(1).max(1000),
  snapshot: BridgeSnapshotSchema.optional(),
  timestamp: z.number(),
});

export const SandboxRuntimeErrorMessageSchema = BridgeEnvelopeBaseSchema.extend({
  type: z.literal('runtime_error'),
  message: z.string().min(1).max(2000),
  line: z.number().int().optional(),
  col: z.number().int().optional(),
  stack: z.string().max(8000).optional(),
  timestamp: z.number(),
});

export const SandboxToHostMessageSchema = z.discriminatedUnion('type', [
  SandboxBridgeReadyMessageSchema,
  SandboxSyncStateMessageSchema,
  SandboxEmitMilestoneMessageSchema,
  SandboxRuntimeErrorMessageSchema,
]);
export type SandboxToHostMessage = z.infer<typeof SandboxToHostMessageSchema>;
export type SandboxSyncStateMessage = z.infer<typeof SandboxSyncStateMessageSchema>;
export type SandboxEmitMilestoneMessage = z.infer<typeof SandboxEmitMilestoneMessageSchema>;
export type SandboxRuntimeErrorMessage = z.infer<typeof SandboxRuntimeErrorMessageSchema>;

export const HostThemeChangeMessageSchema = BridgeEnvelopeBaseSchema.extend({
  type: z.literal('theme_change'),
  theme: ThemeModeSchema,
  cssVars: z.record(z.string(), z.string()),
});
export type HostThemeChangeMessage = z.infer<typeof HostThemeChangeMessageSchema>;

export function parseSandboxMessage(
  raw: unknown,
  expectedChannelToken: string,
): SandboxToHostMessage | null {
  const parsed = SandboxToHostMessageSchema.safeParse(raw);
  if (!parsed.success) return null;
  if (parsed.data.channelToken !== expectedChannelToken) return null;
  return parsed.data;
}
