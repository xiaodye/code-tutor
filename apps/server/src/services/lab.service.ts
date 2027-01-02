import type { BridgeSnapshot, InteractiveLab } from '@warm-tutor/shared';
import { LabNotFoundError, type SessionRepository } from '../repositories/session.repository.js';

/** 新课件记录默认写入的历史修复上限（仅保留持久化兼容字段） */
const DEFAULT_LAB_MAX_REPAIRS = 2;

/** 交互课件持久化协调服务所需依赖 */
export interface LabServiceDependencies {
  /** 会话与课件 PostgreSQL 仓储 */
  sessionRepo: SessionRepository;
}

/**
 * 创建交互课件持久化服务：只负责保存主 Agent 已通过确定性校验的完整课件、按会话读取与画布快照同步，
 * 不再启动任何独立模型子调用或自动修复流程。
 * @param deps 课件仓储依赖
 * @returns
 */
export function createLabService(deps: LabServiceDependencies) {
  return {
    /**
     * 保存主 Agent 已提交并通过静态校验的完整单文件课件，直接进入 `ready` 状态。
     * 不在此处再次校验或调用模型，调用方须在持久化前完成确定性 HTML 校验。
     * @param input 课件元信息、可选章节锚点与完整 HTML
     * @returns
     */
    async createLab(input: {
      sessionId: string;
      turnId?: string | null;
      sectionId?: string;
      title: string;
      objective: string;
      prompt: string;
      html: string;
      signal?: AbortSignal;
    }): Promise<InteractiveLab> {
      if (input.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      return deps.sessionRepo.createLab({
        sessionId: input.sessionId,
        turnId: input.turnId ?? null,
        ...(input.sectionId !== undefined ? { sectionId: input.sectionId } : {}),
        title: input.title,
        objective: input.objective,
        prompt: input.prompt,
        html: input.html,
        status: 'ready',
        maxRepairs: DEFAULT_LAB_MAX_REPAIRS,
      });
    },

    /**
     * 保存主 Agent 已通过静态校验的修订版完整 HTML，原地替换同一课件并重置历史修复计数。
     * 课件不存在或不属于指定会话时返回 null 且不写入。
     * @param input 目标课件 ID、当前会话 ID、完整新 HTML 与修改摘要
     * @returns
     */
    async updateLabHtml(input: {
      labId: string;
      sessionId: string;
      html: string;
      summary: string;
      signal?: AbortSignal;
    }): Promise<InteractiveLab | null> {
      if (input.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      return deps.sessionRepo.replaceLabHtmlInSession({
        labId: input.labId,
        sessionId: input.sessionId,
        html: input.html,
        changeSummary: input.summary,
      });
    },

    /**
     * 按 ID 读取当前会话内的持久化交互课件；课件不存在或属于其他会话时返回 null。
     * @param labId 课件 UUID
     * @param sessionId 当前学习会话 UUID
     * @returns
     */
    async findLabInSession(labId: string, sessionId: string): Promise<InteractiveLab | null> {
      return deps.sessionRepo.getLabByIdInSession(labId, sessionId);
    },

    /**
     * 按 ID 读取持久化交互课件详情。
     * @param labId 课件 UUID
     * @param userId 可选当前登录用户 UUID（用于归属校验）
     * @returns
     */
    async getLab(labId: string, userId?: string): Promise<InteractiveLab> {
      const lab = await deps.sessionRepo.getLabById(labId, userId);
      if (!lab) throw new LabNotFoundError(labId);
      return lab;
    },

    /**
     * 静默持久化前端通过 `TutorBridge.syncState` 防抖上报的最新画布状态快照。
     * @param labId 课件 UUID
     * @param snapshot 最新画布快照对象
     * @param userId 可选当前登录用户 UUID（用于归属校验）
     * @returns
     */
    async syncSnapshot(
      labId: string,
      snapshot: BridgeSnapshot,
      userId?: string,
    ): Promise<InteractiveLab> {
      if (userId) {
        const existing = await deps.sessionRepo.getLabById(labId, userId);
        if (!existing) throw new LabNotFoundError(labId);
      }
      return deps.sessionRepo.updateLab(labId, { snapshot });
    },
  };
}

/** 交互课件持久化服务实例类型 */
export type LabService = ReturnType<typeof createLabService>;
