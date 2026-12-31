import type { ModelConfig } from '@code-tutor/shared';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { type Context, type StopReason, type TextContent } from '@mariozechner/pi-ai';
import { resolvePiModel } from './pi-model-factory.js';

/** 独立 pi-ai 子调用的输入参数（用于课件生成与 Self-Healing，隔离于主对话上下文） */
export interface IndependentSubcallInput {
  /** 已按业务场景绑定的 pi-ai 原生流函数 */
  streamFn: StreamFn;
  /** 模型配置 */
  modelConfig: ModelConfig;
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
 * @param input 子调用流函数、提示词与超时参数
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

    const eventStream = await input.streamFn(model, context, {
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
