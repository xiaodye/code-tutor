import type { StreamFn } from '@earendil-works/pi-agent-core';
import {
  createAssistantMessageEventStream,
  parseStreamingJson,
  type Api,
  type AssistantMessage,
  type JsonObject,
  type Model,
  type SimpleStreamOptions,
  type ToolCall,
  type TranscriptContext,
  type Usage,
} from '@earendil-works/pi-ai';
import type { PiStreamScene } from '../src/agent/model/runtime.js';

/** Fake 单次工具调用的完整参数与流式分片粒度 */
export interface FakePiToolCallSpec {
  /** 工具调用唯一标识 */
  id: string;
  /** 工具名称 */
  name: string;
  /** 工具最终完整入参 */
  arguments: Record<string, unknown>;
  /** 入参 JSON 每个 toolcall_delta 的字符数；省略时一次输出完整 JSON */
  argumentChunkSize?: number;
}

/** Fake 脚本可覆盖的 pi-ai Usage 子集 */
export interface FakePiUsageInput {
  /** 输入 Token 数 */
  input?: number;
  /** 输出 Token 数 */
  output?: number;
  /** 缓存读取 Token 数 */
  cacheRead?: number;
  /** 缓存写入 Token 数 */
  cacheWrite?: number;
  /** 总 Token 数；省略时按 pi-ai 口径由各分量求和 */
  totalTokens?: number;
  /** 分项费用；省略的分项与合计按 0 或分项求和 */
  cost?: Partial<Usage['cost']>;
}

/** Fake 按场景消费的单步完整模型回复 */
export interface FakePiScriptStep {
  /** 仅匹配该调用场景；省略时作为所有场景的顺序兜底脚本 */
  scene?: PiStreamScene;
  /** 输出首个原生事件前的模拟延迟（毫秒） */
  delayMs?: number;
  /** 每个内容 delta 前的模拟延迟（毫秒） */
  deltaDelayMs?: number;
  /** 完整思考文本 */
  thinking?: string;
  /** 思考文本每个 delta 的字符数；省略时一次输出完整文本 */
  thinkingChunkSize?: number;
  /** 完整正文文本 */
  text?: string;
  /** 正文每个 delta 的字符数；省略时一次输出完整文本 */
  textChunkSize?: number;
  /** 本步发起的全部工具调用 */
  toolCalls?: FakePiToolCallSpec[];
  /** 最终 AssistantMessage 的 Token 用量 */
  usage?: FakePiUsageInput;
  /** 显式结束原因；含工具调用时默认为 toolUse，否则为 stop（支持模拟 Pi 1.x 的 deferred 未完成结束原因） */
  stopReason?: Extract<AssistantMessage['stopReason'], 'stop' | 'length' | 'toolUse' | 'deferred'>;
  /** 模拟流中异步错误；设置后以 pi-ai error 事件结束且 stopReason 为 error */
  error?: string;
}

/** Fake 捕获的一次 pi-ai 模型流调用 */
export interface FakePiStreamCall {
  /** 发起调用的业务场景标签 */
  scene: PiStreamScene;
  /** 本次调用解析得到的 pi-ai 模型描述 */
  model: Model<Api>;
  /** 本次调用收到的 Pi 1.x 归一化 TranscriptContext */
  context: TranscriptContext;
  /** 本次调用收到的流式选项（含 AbortSignal 等） */
  options?: SimpleStreamOptions;
}

/** 可注入应用组装的原生 pi-ai Fake Stream 工厂 */
export interface FakePiStream {
  /** 按调用顺序记录的完整调用信息 */
  requests: FakePiStreamCall[];
  /** 为指定业务场景返回原生 pi-ai StreamFn */
  forScene: (scene: PiStreamScene) => StreamFn;
}

/** 构造 pi-ai 全零 Usage 初始值 */
function createZeroUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

/**
 * 将脚本 usage 补齐为 pi-ai 完整 Usage，并保持分项与合计口径一致。
 * @param input 脚本提供的可选 usage 子集
 * @returns
 */
function resolveUsage(input?: FakePiUsageInput): Usage {
  const usage: Usage = {
    input: input?.input ?? 0,
    output: input?.output ?? 0,
    cacheRead: input?.cacheRead ?? 0,
    cacheWrite: input?.cacheWrite ?? 0,
    totalTokens: 0,
    cost: {
      input: input?.cost?.input ?? 0,
      output: input?.cost?.output ?? 0,
      cacheRead: input?.cost?.cacheRead ?? 0,
      cacheWrite: input?.cost?.cacheWrite ?? 0,
      total: input?.cost?.total ?? 0,
    },
  };
  usage.totalTokens =
    input?.totalTokens ?? usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
  usage.cost.total =
    input?.cost?.total ??
    usage.cost.input + usage.cost.output + usage.cost.cacheRead + usage.cost.cacheWrite;
  return usage;
}

/** 将完整文本按指定字符数切分为 delta 列表 */
function splitDelta(value: string, size?: number): string[] {
  if (!value) return [];
  const chunkSize = size && size > 0 ? size : value.length;
  const chunks: string[] = [];
  for (let index = 0; index < value.length; index += chunkSize) {
    chunks.push(value.slice(index, index + chunkSize));
  }
  return chunks;
}

/**
 * 等待指定毫秒并响应 AbortSignal；无延迟时仅检查是否已中止。
 * @param delayMs 需要等待的毫秒数（非正数视为无需等待）
 * @param signal 外部中止信号
 * @returns
 */
function waitForDelay(delayMs: number | undefined, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  if (!delayMs || delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 创建仅存在于测试侧、实现 pi-ai 原生 StreamFn 契约的确定性 Fake Stream 工厂：
 * 脚本按场景优先匹配，其次消费未绑定场景的步骤，全部消费后回放最后一步。
 * @param script 按顺序或场景消费的完整回复脚本
 * @returns
 */
export function createFakePiStream(script: FakePiScriptStep[]): FakePiStream {
  const consumed = script.map(() => false);
  const requests: FakePiStreamCall[] = [];

  /**
   * 选取本次场景对应的未消费脚本步骤。
   * @param scene 当前调用场景
   * @returns
   */
  const pickNextStep = (scene: PiStreamScene): FakePiScriptStep | undefined => {
    const matchedIndex = script.findIndex(
      (step, index) => !consumed[index] && step.scene === scene,
    );
    if (matchedIndex >= 0) {
      consumed[matchedIndex] = true;
      return script[matchedIndex];
    }
    const fallbackIndex = script.findIndex(
      (step, index) => !consumed[index] && step.scene === undefined,
    );
    if (fallbackIndex >= 0) {
      consumed[fallbackIndex] = true;
      return script[fallbackIndex];
    }
    return script[script.length - 1];
  };

  const forScene = (scene: PiStreamScene): StreamFn => {
    return (model, context, options) => {
      requests.push({
        scene,
        model: model as Model<Api>,
        context: { ...context, messages: [...context.messages] },
        options,
      });
      const step = pickNextStep(scene);
      const eventStream = createAssistantMessageEventStream();
      const partial: AssistantMessage = {
        role: 'assistant',
        content: [],
        api: model.api,
        provider: model.provider,
        model: model.id,
        usage: createZeroUsage(),
        stopReason: 'stop',
        timestamp: Date.now(),
      };
      const signal = options?.signal;

      const emitThinkingBlock = async (thinking: string, chunkSize?: number) => {
        const blockIndex = partial.content.length;
        const block = { type: 'thinking' as const, thinking: '' };
        partial.content.push(block);
        eventStream.push({
          type: 'thinking_start',
          contentIndex: blockIndex,
          partial: structuredClone(partial),
        });
        for (const delta of splitDelta(thinking, chunkSize)) {
          await waitForDelay(step?.deltaDelayMs, signal);
          block.thinking += delta;
          eventStream.push({
            type: 'thinking_delta',
            contentIndex: blockIndex,
            delta,
            partial: structuredClone(partial),
          });
        }
        eventStream.push({
          type: 'thinking_end',
          contentIndex: blockIndex,
          content: block.thinking,
          partial: structuredClone(partial),
        });
      };

      const emitTextBlock = async (text: string, chunkSize?: number) => {
        const blockIndex = partial.content.length;
        const block = { type: 'text' as const, text: '' };
        partial.content.push(block);
        eventStream.push({
          type: 'text_start',
          contentIndex: blockIndex,
          partial: structuredClone(partial),
        });
        for (const delta of splitDelta(text, chunkSize)) {
          await waitForDelay(step?.deltaDelayMs, signal);
          block.text += delta;
          eventStream.push({
            type: 'text_delta',
            contentIndex: blockIndex,
            delta,
            partial: structuredClone(partial),
          });
        }
        eventStream.push({
          type: 'text_end',
          contentIndex: blockIndex,
          content: block.text,
          partial: structuredClone(partial),
        });
      };

      const emitToolCall = async (spec: FakePiToolCallSpec) => {
        const blockIndex = partial.content.length;
        const fullJson = JSON.stringify(spec.arguments ?? {});
        const toolCall: ToolCall = {
          type: 'toolCall',
          id: spec.id,
          name: spec.name,
          arguments: {},
        };
        partial.content.push(toolCall);
        eventStream.push({
          type: 'toolcall_start',
          contentIndex: blockIndex,
          partial: structuredClone(partial),
        });
        let partialJson = '';
        for (const delta of splitDelta(fullJson, spec.argumentChunkSize)) {
          await waitForDelay(step?.deltaDelayMs, signal);
          partialJson += delta;
          toolCall.arguments = parseStreamingJson<JsonObject>(partialJson);
          eventStream.push({
            type: 'toolcall_delta',
            contentIndex: blockIndex,
            delta,
            partial: structuredClone(partial),
          });
        }
        toolCall.arguments = JSON.parse(fullJson) as JsonObject;
        eventStream.push({
          type: 'toolcall_end',
          contentIndex: blockIndex,
          toolCall: structuredClone(toolCall),
          partial: structuredClone(partial),
        });
      };

      void (async () => {
        try {
          eventStream.push({ type: 'start', partial: structuredClone(partial) });
          if (!step) {
            throw new Error('Fake pi stream has no scripted response for this call');
          }
          await waitForDelay(step.delayMs, signal);
          if (step.thinking) {
            await emitThinkingBlock(step.thinking, step.thinkingChunkSize);
          }
          if (step.text) {
            await emitTextBlock(step.text, step.textChunkSize);
          }
          for (const toolCall of step.toolCalls ?? []) {
            await emitToolCall(toolCall);
          }
          await waitForDelay(undefined, signal);
          if (step.error) {
            throw new Error(step.error);
          }
          const reason = step.stopReason ?? (step.toolCalls?.length ? 'toolUse' : 'stop');
          partial.usage = resolveUsage(step.usage);
          partial.stopReason = reason;
          const final = structuredClone(partial);
          eventStream.push({ type: 'done', reason, message: final });
          eventStream.end(final);
        } catch (error) {
          const isAbort =
            signal?.aborted || (error instanceof Error && error.name === 'AbortError');
          const reason = isAbort ? 'aborted' : 'error';
          partial.stopReason = reason;
          partial.errorMessage = error instanceof Error ? error.message : String(error);
          const final = structuredClone(partial);
          eventStream.push({ type: 'error', reason, error: final });
          eventStream.end(final);
        }
      })();

      return eventStream;
    };
  };

  return { requests, forScene };
}
