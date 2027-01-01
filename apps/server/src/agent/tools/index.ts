import type { AgentTool } from '@earendil-works/pi-agent-core';
import { createCreateInteractiveLabTool } from './create-interactive-lab.js';
import { createCreateLivingTextbookTool } from './create-living-textbook.js';
import { createFetchWebpageTool } from './fetch-webpage.js';
import { createGenerateInteractiveLabTool } from './generate-interactive-lab.js';
import { createPatchLivingTextbookTool } from './patch-living-textbook.js';
import type { TutorToolContext } from './types.js';
import { createUpdateInteractiveLabTool } from './update-interactive-lab.js';
import { createWebSearchTool } from './web-search.js';

export type {
  TutorBackgroundLabSpec,
  TutorToolContext,
  TutorToolDetails,
  TutorToolLabUpdate,
  TutorToolLessonUpdate,
} from './types.js';

/**
 * 统一装配主私教 Pi 1.x 原生工具集合：
 * 始终挂载 3 个交互课件工具；按 `ctx.lessonRepo` 存在性条件挂载 2 个活教材工具；
 * 按 `ctx.researchService` 存在性条件挂载 2 个只读联网调研工具。
 * @param ctx 私教工具精简领域依赖上下文
 * @returns 已就绪的原生 Pi `AgentTool` 列表
 */
export function createTutorTools(ctx: TutorToolContext): AgentTool<any>[] {
  const tools: AgentTool<any>[] = [
    createGenerateInteractiveLabTool(ctx),
    createCreateInteractiveLabTool(ctx),
    createUpdateInteractiveLabTool(ctx),
  ];

  if (ctx.lessonRepo) {
    tools.push(
      createCreateLivingTextbookTool(ctx, ctx.lessonRepo),
      createPatchLivingTextbookTool(ctx, ctx.lessonRepo),
    );
  }

  if (ctx.researchService) {
    tools.push(
      createWebSearchTool(ctx.researchService),
      createFetchWebpageTool(ctx.researchService),
    );
  }

  return tools;
}
