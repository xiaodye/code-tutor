import type {
  LlmStreamMessage,
  LlmStreamPort,
  LlmStreamRequest,
  ModelConfig,
} from '@code-tutor/shared';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import {
  createAssistantMessageEventStream,
  parseStreamingJson,
  streamSimple,
  type Api,
  type AssistantMessage,
  type Context,
  type Message,
  type Model,
  type SimpleStreamOptions,
  type StopReason,
  type TextContent,
  type ThinkingContent,
  type ToolCall,
  type Usage,
} from '@mariozechner/pi-ai';
import { resolvePiModel } from './pi-model-factory.js';

/**
 * 构造全零初始值的 `pi-ai` Token 用量与费用对象。
 * @returns
 */
function createZeroUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: 0,
    },
  };
}

/**
 * 将 `pi-ai` 对话消息数组序列化为最外层 `LlmStreamPort` 所需的精简消息列表。
 * @param messages `pi-ai` 上下文消息数组
 * @returns
 */
function serializePiMessages(messages: Message[]): LlmStreamMessage[] {
  const out: LlmStreamMessage[] = [];
  for (const msg of messages) {
    if (msg.role === 'user') {
      const text =
        typeof msg.content === 'string'
          ? msg.content
          : msg.content
              .filter((item): item is TextContent => item.type === 'text')
              .map((item) => item.text)
              .join('\n');
      out.push({ role: 'user', content: text });
    } else if (msg.role === 'assistant') {
      const text = msg.content
        .filter((item): item is TextContent => item.type === 'text')
        .map((item) => item.text)
        .join('');
      const toolCalls = msg.content
        .filter((item): item is ToolCall => item.type === 'toolCall')
        .map((tc) => ({
          id: tc.id,
          name: tc.name,
          arguments: tc.arguments,
        }));
      out.push({
        role: 'assistant',
        content: text,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
      });
    } else if (msg.role === 'toolResult') {
      const text = msg.content
        .filter((item): item is TextContent => item.type === 'text')
        .map((item) => item.text)
        .join('\n');
      out.push({
        role: 'toolResult',
        content: text,
        toolCallId: msg.toolCallId,
        toolName: msg.toolName,
      });
    }
  }
  return out;
}

/**
 * 将最外层测试接缝 `LlmStreamPort` 适配为 `@mariozechner/pi-agent-core` 所需的 `StreamFn`。
 * 当未注入自定义 `llm` 时自动使用 `@mariozechner/pi-ai` 的 `streamSimple` 发起真实模型调用。
 * @param llm 可选最外层 Fake/自定义流端口（生产环境留空）
 * @param purpose 调用用途标记（用于测试断言区分主对话与独立课件子调用）
 * @returns
 */
export function createPiStreamFn(
  llm?: LlmStreamPort,
  purpose: LlmStreamRequest['purpose'] = 'tutor',
): StreamFn {
  if (!llm) {
    return (model, context, options) => streamSimple(model, context, options);
  }

  return (model: Model<Api>, context: Context, options?: SimpleStreamOptions) => {
    const eventStream = createAssistantMessageEventStream();

    void (async () => {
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

      let thinkingIdx: number | null = null;
      let textIdx: number | null = null;
      let hasToolCalls = false;
      let explicitStopReason: 'stop' | 'length' | 'toolUse' | null = null;
      const streamingToolCalls = new Map<
        string,
        { contentIndex: number; toolCall: ToolCall; partialJson: string }
      >();

      const flushStreamingToolCalls = () => {
        for (const entry of streamingToolCalls.values()) {
          entry.toolCall.arguments = parseStreamingJson<Record<string, unknown>>(entry.partialJson);
          eventStream.push({
            type: 'toolcall_end',
            contentIndex: entry.contentIndex,
            toolCall: entry.toolCall,
            partial,
          });
        }
        streamingToolCalls.clear();
      };

      eventStream.push({ type: 'start', partial });

      try {
        const request: LlmStreamRequest = {
          provider: String(model.provider),
          model: model.id,
          purpose,
          systemPrompt: context.systemPrompt,
          messages: serializePiMessages(context.messages),
          toolNames: context.tools?.map((t) => t.name),
          signal: options?.signal,
        };

        for await (const chunk of llm.stream(request)) {
          if (options?.signal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }

          if (chunk.type === 'thinking_delta') {
            if (thinkingIdx === null) {
              thinkingIdx = partial.content.length;
              partial.content.push({ type: 'thinking', thinking: '' });
              eventStream.push({ type: 'thinking_start', contentIndex: thinkingIdx, partial });
            }
            const block = partial.content[thinkingIdx] as ThinkingContent;
            block.thinking += chunk.text;
            eventStream.push({
              type: 'thinking_delta',
              contentIndex: thinkingIdx,
              delta: chunk.text,
              partial,
            });
          } else if (chunk.type === 'text_delta') {
            if (thinkingIdx !== null) {
              const block = partial.content[thinkingIdx] as ThinkingContent;
              eventStream.push({
                type: 'thinking_end',
                contentIndex: thinkingIdx,
                content: block.thinking,
                partial,
              });
              thinkingIdx = null;
            }
            if (textIdx === null) {
              textIdx = partial.content.length;
              partial.content.push({ type: 'text', text: '' });
              eventStream.push({ type: 'text_start', contentIndex: textIdx, partial });
            }
            const block = partial.content[textIdx] as TextContent;
            block.text += chunk.text;
            eventStream.push({
              type: 'text_delta',
              contentIndex: textIdx,
              delta: chunk.text,
              partial,
            });
          } else if (chunk.type === 'tool_call_delta') {
            hasToolCalls = true;
            let entry = streamingToolCalls.get(chunk.id);
            if (!entry) {
              const callIdx = partial.content.length;
              const toolCall: ToolCall = {
                type: 'toolCall',
                id: chunk.id,
                name: chunk.name,
                arguments: {},
              };
              partial.content.push(toolCall);
              entry = { contentIndex: callIdx, toolCall, partialJson: '' };
              streamingToolCalls.set(chunk.id, entry);
              eventStream.push({ type: 'toolcall_start', contentIndex: callIdx, partial });
            }
            entry.partialJson += chunk.argsDelta;
            entry.toolCall.arguments = parseStreamingJson<Record<string, unknown>>(
              entry.partialJson,
            );
            eventStream.push({
              type: 'toolcall_delta',
              contentIndex: entry.contentIndex,
              delta: chunk.argsDelta,
              partial,
            });
          } else if (chunk.type === 'tool_call') {
            hasToolCalls = true;
            const callIdx = partial.content.length;
            const toolCall: ToolCall = {
              type: 'toolCall',
              id: chunk.id,
              name: chunk.name,
              arguments: chunk.arguments,
            };
            partial.content.push(toolCall);
            eventStream.push({ type: 'toolcall_start', contentIndex: callIdx, partial });
            eventStream.push({
              type: 'toolcall_end',
              contentIndex: callIdx,
              toolCall,
              partial,
            });
          } else if (chunk.type === 'usage') {
            partial.usage.input += chunk.inputTokens;
            partial.usage.output += chunk.outputTokens;
            partial.usage.totalTokens = partial.usage.input + partial.usage.output;
          } else if (chunk.type === 'done') {
            explicitStopReason = chunk.stopReason ?? null;
            break;
          }
        }

        flushStreamingToolCalls();

        if (thinkingIdx !== null) {
          const block = partial.content[thinkingIdx] as ThinkingContent;
          eventStream.push({
            type: 'thinking_end',
            contentIndex: thinkingIdx,
            content: block.thinking,
            partial,
          });
        }
        if (textIdx !== null) {
          const block = partial.content[textIdx] as TextContent;
          eventStream.push({
            type: 'text_end',
            contentIndex: textIdx,
            content: block.text,
            partial,
          });
        }

        const reason = explicitStopReason ?? (hasToolCalls ? 'toolUse' : 'stop');
        partial.stopReason = reason;
        eventStream.push({ type: 'done', reason, message: partial });
        eventStream.end(partial);
      } catch (err) {
        const isAbort =
          options?.signal?.aborted || (err instanceof Error && err.name === 'AbortError');
        const reason = isAbort ? 'aborted' : 'error';
        partial.stopReason = reason;
        partial.errorMessage = err instanceof Error ? err.message : String(err);
        eventStream.push({ type: 'error', reason, error: partial });
        eventStream.end(partial);
      }
    })();

    return eventStream;
  };
}

/** 独立 pi-ai 子调用的输入参数（用于课件生成与 Self-Healing，隔离于主对话上下文） */
export interface IndependentSubcallInput {
  /** 可选最外层测试接缝流端口 */
  llm?: LlmStreamPort;
  /** 模型配置 */
  modelConfig: ModelConfig;
  /** 场景标识（课件生成、增量迭代、自修复或记忆蒸馏） */
  purpose: 'lab_generate' | 'lab_iterate' | 'lab_heal' | 'memory_distill';
  /** 独立子调用系统提示词 */
  systemPrompt: string;
  /** 独立子调用用户指令 */
  prompt: string;
  /** 外部中止信号 */
  signal?: AbortSignal;
  /** 单次调用硬超时上限（毫秒） */
  timeoutMs?: number;
}

/** 独立 pi-ai 子调用的聚合结果 */
export interface IndependentSubcallResult {
  /** 完整模型输出正文 */
  text: string;
  /** 本次子调用输入 Token 数 */
  inputTokens: number;
  /** 本次子调用输出 Token 数 */
  outputTokens: number;
  /** 模型流式结束原因（stop / length / toolUse / error / aborted，用于检测长度截断） */
  stopReason: StopReason;
}

/**
 * 发起一次与主 Pi Agent 完全隔离的独立 `pi-ai` 子调用（带硬超时与中止级联）。
 * 严禁将子调用产生的长 HTML 写入主对话历史。
 * @param input 子调用配置、提示词与超时参数
 * @returns
 */
export async function runIndependentPiSubcall(
  input: IndependentSubcallInput,
): Promise<IndependentSubcallResult> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (input.signal) {
    if (input.signal.aborted) {
      controller.abort();
    } else {
      input.signal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  let timedOut = false;
  const timeoutTimer =
    input.timeoutMs && input.timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, input.timeoutMs)
      : null;

  try {
    const model = resolvePiModel(input.modelConfig);
    const streamFn = createPiStreamFn(input.llm, input.purpose);
    const context: Context = {
      systemPrompt: input.systemPrompt,
      messages: [
        {
          role: 'user',
          content: input.prompt,
          timestamp: Date.now(),
        },
      ],
    };

    const eventStream = await streamFn(model, context, {
      apiKey:
        input.modelConfig.apiKey ||
        (input.modelConfig.provider === 'ollama' ? 'ollama-local' : undefined),
      signal: controller.signal,
    });

    let text = '';
    for await (const event of eventStream) {
      if (event.type === 'text_delta') {
        text += event.delta;
      }
    }

    const finalMsg = await eventStream.result();
    if (finalMsg.stopReason === 'aborted' || timedOut) {
      if (timedOut) {
        throw new Error(`独立子调用超时（>${input.timeoutMs}ms）`);
      }
      throw new DOMException('Aborted', 'AbortError');
    }
    if (finalMsg.stopReason === 'error') {
      throw new Error(finalMsg.errorMessage || '独立模型子调用失败');
    }

    if (!text) {
      text = finalMsg.content
        .filter((item): item is TextContent => item.type === 'text')
        .map((item) => item.text)
        .join('');
    }

    return {
      text,
      inputTokens: finalMsg.usage.input,
      outputTokens: finalMsg.usage.output,
      stopReason: finalMsg.stopReason,
    };
  } catch (err) {
    if (timedOut) {
      throw new Error(`独立子调用超时（>${input.timeoutMs}ms）`, { cause: err });
    }
    throw err;
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    input.signal?.removeEventListener('abort', onParentAbort);
  }
}
