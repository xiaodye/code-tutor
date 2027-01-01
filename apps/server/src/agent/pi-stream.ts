import type { StreamFn } from '@mariozechner/pi-agent-core';

/** 独立模型流调用的业务场景标签 */
export type PiStreamScene = 'tutor' | 'lab_generate' | 'lab_iterate' | 'lab_heal';

/** 按业务调用场景返回 pi-ai 原生 StreamFn 的组合根工厂 */
export type PiStreamFnFactory = (scene: PiStreamScene) => StreamFn;
