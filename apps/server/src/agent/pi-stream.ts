import type { LlmUsageScene } from '@code-tutor/shared';
import type { StreamFn } from '@mariozechner/pi-agent-core';

/** 按业务调用场景返回 pi-ai 原生 StreamFn 的组合根工厂 */
export type PiStreamFnFactory = (scene: LlmUsageScene) => StreamFn;
