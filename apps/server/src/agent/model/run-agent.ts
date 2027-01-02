import { Agent, type AgentEvent, type AgentOptions } from '@earendil-works/pi-agent-core';
import type { ModelConfig } from '@warm-tutor/shared';
import {
  resolvePiApiKey,
  resolvePiModel,
  type PiStreamFnFactory,
  type PiStreamScene,
} from './runtime.js';

/** 主私教和独立课件 Agent 共用的单次运行参数。 */
interface RunPiAgentInput {
  /** 当前用户解密后的模型配置 */
  modelConfig: ModelConfig;
  /** 供模型流接缝区分当前业务的标签 */
  scene: PiStreamScene;
  /** 按业务场景装配原生 Pi 模型流 */
  streamFnFactory: PiStreamFnFactory;
  /** 本次运行的用户任务消息 */
  prompt: string;
  /** 系统提示词、历史消息、推理级别和工具，各场景独立装配 */
  initialState: NonNullable<AgentOptions['initialState']>;
  /** 可选会话标识，用于主私教的模型缓存 */
  sessionId?: string;
  /** 将领域上下文转换为传给模型的消息 */
  convertToLlm?: AgentOptions['convertToLlm'];
  /** 可选回合或请求取消信号 */
  signal?: AbortSignal;
  /** 单次模型调用超时（毫秒） */
  timeoutMs?: number;
  /** 可选原生事件消费者 */
  onEvent?: (event: AgentEvent) => void;
  /** 在单个模型回合后停止，由调用方决定是否再次请求 */
  singleTurn?: boolean;
}

/**
 * 执行一次独立 Pi Agent 运行，统一解析模型、认证、模型流、取消和最终回复。
 * @param input 单次运行配置
 * @returns 本次运行的末条助手回复及 Agent 错误
 */
export async function runPiAgent(input: RunPiAgentInput) {
  input.signal?.throwIfAborted();
  const agent = new Agent({
    streamFn: input.streamFnFactory(input.scene),
    getApiKey: () => resolvePiApiKey(input.modelConfig),
    initialState: { ...input.initialState, model: resolvePiModel(input.modelConfig) },
    sessionId: input.sessionId,
    convertToLlm: input.convertToLlm,
    finishTurn: input.singleTurn ? () => ({ action: 'end' }) : undefined,
  });
  const initialMessageCount = agent.state.messages.length;
  const unsubscribe = input.onEvent && agent.subscribe(input.onEvent);
  const abort = () => agent.abort();
  input.signal?.addEventListener('abort', abort, { once: true });
  const timeout =
    input.timeoutMs && input.timeoutMs > 0 ? AbortSignal.timeout(input.timeoutMs) : undefined;
  timeout?.addEventListener('abort', abort, { once: true });
  try {
    await agent.prompt(input.prompt);
  } catch (error) {
    if (!timeout?.aborted || input.signal?.aborted) throw error;
  } finally {
    unsubscribe?.();
    input.signal?.removeEventListener('abort', abort);
    timeout?.removeEventListener('abort', abort);
  }
  if (timeout?.aborted && !input.signal?.aborted) {
    throw new Error('独立子调用超时（>' + input.timeoutMs + 'ms）');
  }
  for (let index = agent.state.messages.length - 1; index >= initialMessageCount; index--) {
    const reply = agent.state.messages[index];
    if (reply?.role === 'assistant') return { reply, errorMessage: agent.state.errorMessage };
  }
  return { reply: undefined, errorMessage: agent.state.errorMessage };
}
