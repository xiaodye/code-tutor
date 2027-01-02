import {
  ModelProviderSchema,
  type BridgeSnapshot,
  type CreateSessionInput,
  type InteractiveLab,
  type InteractiveLabStatus,
  type LearningSession,
  type LessonChangeCard,
  type LessonSelectionQuote,
  type MilestoneKind,
  type ModelProvider,
  type ResearchStepRecord,
  type SessionDetailResponse,
  type TurnRecord,
  type TurnStatus,
  type TurnToolCallRecord,
} from '@warm-tutor/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { interactiveLabs, learningSessions, learningTurns, lessonDocuments } from '../db/schema.js';
import { mapLessonRow } from './lesson.repository.js';

/** 当目标学习会话不存在时抛出的领域异常 */
export class SessionNotFoundError extends Error {
  /** 机器可读错误码 */
  readonly code = 'SESSION_NOT_FOUND';

  constructor(id: string) {
    super(`未找到学习会话：${id}`);
    this.name = 'SessionNotFoundError';
  }
}

/** 当目标交互课件不存在时抛出的领域异常 */
export class LabNotFoundError extends Error {
  /** 机器可读错误码 */
  readonly code = 'LAB_NOT_FOUND';

  constructor(id: string) {
    super(`未找到交互课件：${id}`);
    this.name = 'LabNotFoundError';
  }
}

/**
 * 将数据库模型提供商字符串归一化为合法的 `ModelProvider` 枚举或 `null`。
 * @param raw 数据库原始模型提供商字段值
 * @returns
 */
function toProvider(raw: string | null): ModelProvider | null {
  const parsed = ModelProviderSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * 将数据库回合角色字符串归一化为合法的 `TurnRecord['role']` 枚举。
 * @param raw 数据库原始角色字段值
 * @returns
 */
function toTurnRole(raw: string): TurnRecord['role'] {
  if (raw === 'user' || raw === 'assistant' || raw === 'milestone') return raw;
  return 'assistant';
}

/**
 * 将数据库回合状态字符串归一化为合法的 `TurnStatus` 枚举。
 * @param raw 数据库原始状态字段值
 * @returns
 */
function toTurnStatus(raw: string): TurnStatus {
  if (raw === 'streaming' || raw === 'completed' || raw === 'aborted' || raw === 'error') {
    return raw;
  }
  return 'completed';
}

/**
 * 将数据库里程碑类型字符串归一化为合法的 `MilestoneKind` 枚举或 `null`。
 * @param raw 数据库原始里程碑类型字段值
 * @returns
 */
function toMilestoneKind(raw: string | null): MilestoneKind | null {
  if (
    raw === 'lab_complete' ||
    raw === 'stuck' ||
    raw === 'repeated_mistake' ||
    raw === 'checkpoint'
  ) {
    return raw;
  }
  return null;
}

/**
 * 将数据库课件状态字符串归一化为合法的 `InteractiveLabStatus` 枚举。
 * @param raw 数据库原始课件状态字段值
 * @returns
 */
function toLabStatus(raw: string): InteractiveLabStatus {
  if (raw === 'generating' || raw === 'ready' || raw === 'healing' || raw === 'failed') return raw;
  return 'ready';
}

/**
 * 将 `learning_sessions` 数据库行映射为 `LearningSession` 领域对象。
 * @param row Drizzle 查询返回的会话表行记录
 * @returns
 */
function mapSessionRow(row: typeof learningSessions.$inferSelect): LearningSession {
  return {
    id: row.id,
    title: row.title,
    activeLabId: row.activeLabId ?? null,
    modelProvider: toProvider(row.modelProvider),
    modelName: row.modelName ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 将 `learning_turns` 数据库行映射为 `TurnRecord` 领域对象。
 * @param row Drizzle 查询返回的回合表行记录
 * @returns
 */
function mapTurnRow(row: typeof learningTurns.$inferSelect): TurnRecord {
  return {
    id: row.id,
    sessionId: row.sessionId,
    role: toTurnRole(row.role),
    content: row.content,
    thinking: row.thinking,
    status: toTurnStatus(row.status),
    toolCalls: row.toolCalls ?? [],
    researchSteps: row.researchSteps ?? [],
    changeCards: row.changeCards ?? [],
    selectionQuote: row.selectionQuote ?? null,
    labId: row.labId ?? null,
    milestoneKind: toMilestoneKind(row.milestoneKind),
    snapshot: row.snapshot ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 将 `interactive_labs` 数据库行映射为 `InteractiveLab` 领域对象。
 * @param row Drizzle 查询返回的交互课件表行记录
 * @returns
 */
function mapLabRow(row: typeof interactiveLabs.$inferSelect): InteractiveLab {
  return {
    id: row.id,
    sessionId: row.sessionId,
    turnId: row.turnId ?? null,
    title: row.title,
    sectionId: row.sectionId || 'lab',
    objective: row.objective,
    prompt: row.prompt,
    html: row.html,
    snapshot: row.snapshot ?? null,
    repairCount: row.repairCount,
    maxRepairs: row.maxRepairs,
    status: toLabStatus(row.status),
    lastError: row.lastError ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 创建基于 PostgreSQL + Drizzle ORM 的学习会话、回合消息与交互课件仓储。
 * @param database PostgreSQL 客户端实例
 * @returns
 */
export function createSessionRepository(database: DatabaseClient) {
  const { db } = database;

  /**
   * 在事务中按锚点读取并覆写课件 HTML；未命中时返回 null，由调用方决定抛错或降级。
   * @param input 目标课件 ID、可选会话归属限制、新 HTML 与修改摘要
   * @returns
   */
  const replaceLabHtmlScoped = async (input: {
    labId: string;
    sessionId?: string;
    html: string;
    changeSummary?: string;
  }): Promise<InteractiveLab | null> =>
    db.transaction(async (tx) => {
      const predicate =
        input.sessionId === undefined
          ? eq(interactiveLabs.id, input.labId)
          : and(
              eq(interactiveLabs.id, input.labId),
              eq(interactiveLabs.sessionId, input.sessionId),
            );
      const currentRows = await tx.select().from(interactiveLabs).where(predicate).limit(1);
      const current = currentRows[0];
      if (!current) return null;

      const nextPrompt = input.changeSummary
        ? `${current.prompt}\n[更新] ${input.changeSummary}`.trim()
        : current.prompt;

      const [updated] = await tx
        .update(interactiveLabs)
        .set({
          html: input.html,
          prompt: nextPrompt,
          status: 'ready',
          repairCount: 0,
          lastError: null,
          updatedAt: new Date(),
        })
        .where(eq(interactiveLabs.id, input.labId))
        .returning();
      return updated ? mapLabRow(updated) : null;
    });

  return {
    /**
     * 按最近更新时间倒序列出指定用户的学习会话。
     * @param userId 当前登录用户 UUID
     * @returns
     */
    async listSessions(userId: string): Promise<LearningSession[]> {
      const rows = await db
        .select()
        .from(learningSessions)
        .where(eq(learningSessions.userId, userId))
        .orderBy(desc(learningSessions.updatedAt));
      return rows.map(mapSessionRow);
    },

    /**
     * 在指定用户名下创建一个新的学习会话。
     * @param userId 当前登录用户 UUID
     * @param input 会话初始标题与模型绑定信息
     * @returns
     */
    async createSession(userId: string, input: CreateSessionInput): Promise<LearningSession> {
      const [inserted] = await db
        .insert(learningSessions)
        .values({
          userId,
          title: input.title,
          modelProvider: input.modelProvider ?? null,
          modelName: input.modelName ?? null,
        })
        .returning();
      if (!inserted) throw new Error('Failed to create learning session');
      return mapSessionRow(inserted);
    },

    /**
     * 按 UUID 读取单个会话基础信息；传入 `userId` 时强校验归属，不存在或越权返回 null。
     * @param id 会话 UUID
     * @param userId 可选当前登录用户 UUID
     * @returns
     */
    async getSessionById(id: string, userId?: string): Promise<LearningSession | null> {
      const whereClause = userId
        ? and(eq(learningSessions.id, id), eq(learningSessions.userId, userId))
        : eq(learningSessions.id, id);
      const rows = await db.select().from(learningSessions).where(whereClause).limit(1);
      const row = rows[0];
      return row ? mapSessionRow(row) : null;
    },

    /**
     * 读取发起回合所需的会话标识、标题和活跃课件，限定在当前用户下。
     * @param id 会话 UUID
     * @param userId 当前用户 UUID
     * @returns 不存在或越权时返回空值
     */
    async getTurnSession(id: string, userId: string) {
      const [session] = await db
        .select({
          id: learningSessions.id,
          title: learningSessions.title,
          activeLabId: learningSessions.activeLabId,
        })
        .from(learningSessions)
        .where(and(eq(learningSessions.id, id), eq(learningSessions.userId, userId)));
      return session;
    },

    /**
     * 按时间正序读取回合历史。
     * @param sessionId 已验证归属的会话 UUID
     * @returns
     */
    async listSessionTurns(sessionId: string) {
      const rows = await db
        .select()
        .from(learningTurns)
        .where(eq(learningTurns.sessionId, sessionId))
        .orderBy(asc(learningTurns.createdAt));
      return rows.map(mapTurnRow);
    },

    /**
     * 读取教学上下文使用的课件摘要。
     * @param sessionId 已验证归属的会话 UUID
     * @returns
     */
    async listSessionLabSummaries(sessionId: string) {
      const { id, sectionId, title, status } = interactiveLabs;
      const rows = await db
        .select({ id, sectionId, title, status })
        .from(interactiveLabs)
        .where(eq(interactiveLabs.sessionId, sessionId))
        .orderBy(desc(interactiveLabs.createdAt));
      return rows.map((row) => ({
        ...row,
        sectionId: row.sectionId || 'lab',
        status: toLabStatus(row.status),
      }));
    },

    /**
     * 读取指定会话中的课件快照。
     * @param sessionId 已验证归属的会话 UUID
     * @param labId 已验证归属的课件 UUID
     * @returns 课件或快照不存在时返回 null
     */
    async getSessionLabSnapshot(sessionId: string, labId: string) {
      const [lab] = await db
        .select({ snapshot: interactiveLabs.snapshot })
        .from(interactiveLabs)
        .where(and(eq(interactiveLabs.id, labId), eq(interactiveLabs.sessionId, sessionId)));
      return lab?.snapshot ?? null;
    },

    /**
     * 读取会话详情（含按时间正序排列的全部历史回合与所有历史交互课件）。
     * @param id 会话 UUID
     * @param userId 可选当前登录用户 UUID
     * @returns
     */
    async getSessionDetail(id: string, userId?: string): Promise<SessionDetailResponse> {
      const session = await this.getSessionById(id, userId);
      if (!session) throw new SessionNotFoundError(id);

      const [turns, labRows, lessonRows] = await Promise.all([
        this.listSessionTurns(id),
        db
          .select()
          .from(interactiveLabs)
          .where(eq(interactiveLabs.sessionId, id))
          .orderBy(desc(interactiveLabs.createdAt)),
        db.select().from(lessonDocuments).where(eq(lessonDocuments.sessionId, id)).limit(1),
      ]);

      const lessonRow = lessonRows[0];
      return {
        session,
        turns,
        labs: labRows.map(mapLabRow),
        lesson: lessonRow ? mapLessonRow(lessonRow) : null,
      };
    },

    /**
     * 更新会话的活跃课件、模型记录或标题。
     * @param id 会话 UUID
     * @param patch 需要更新的字段子集
     * @param userId 可选当前登录用户 UUID
     * @returns
     */
    async updateSession(
      id: string,
      patch: {
        title?: string;
        activeLabId?: string | null;
        modelProvider?: ModelProvider | null;
        modelName?: string | null;
      },
      userId?: string,
    ): Promise<LearningSession> {
      const whereClause = userId
        ? and(eq(learningSessions.id, id), eq(learningSessions.userId, userId))
        : eq(learningSessions.id, id);
      const [updated] = await db
        .update(learningSessions)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(whereClause)
        .returning();
      if (!updated) throw new SessionNotFoundError(id);
      return mapSessionRow(updated);
    },

    /**
     * 按 UUID 删除学习会话（由数据库外键级联清理关联回合与交互课件）。
     * @param id 会话 UUID
     * @param userId 可选当前登录用户 UUID
     * @returns 是否命中并成功删除
     */
    async deleteSession(id: string, userId?: string): Promise<boolean> {
      const whereClause = userId
        ? and(eq(learningSessions.id, id), eq(learningSessions.userId, userId))
        : eq(learningSessions.id, id);
      const deleted = await db
        .delete(learningSessions)
        .where(whereClause)
        .returning({ id: learningSessions.id });
      return deleted.length > 0;
    },

    /**
     * 在指定会话下插入一条回合消息记录。
     * @param input 回合字段
     * @returns
     */
    async createTurn(input: {
      sessionId: string;
      role: TurnRecord['role'];
      content: string;
      thinking?: string;
      status?: TurnStatus;
      labId?: string | null;
      milestoneKind?: MilestoneKind | null;
      snapshot?: BridgeSnapshot | null;
      selectionQuote?: LessonSelectionQuote | null;
    }): Promise<TurnRecord> {
      const [inserted] = await db
        .insert(learningTurns)
        .values({
          sessionId: input.sessionId,
          role: input.role,
          content: input.content,
          thinking: input.thinking ?? '',
          status: input.status ?? 'completed',
          labId: input.labId ?? null,
          milestoneKind: input.milestoneKind ?? null,
          snapshot: input.snapshot ?? null,
          selectionQuote: input.selectionQuote ?? null,
        })
        .returning();
      if (!inserted) throw new Error('Failed to insert learning turn');
      return mapTurnRow(inserted);
    },

    /**
     * 更新指定回合的正文、思考内容、工具调用明细、关联课件及终态。
     * @param turnId 回合 UUID
     * @param patch 待更新字段
     * @returns
     */
    async updateTurn(
      turnId: string,
      patch: {
        content?: string;
        thinking?: string;
        status?: TurnStatus;
        toolCalls?: TurnToolCallRecord[];
        researchSteps?: ResearchStepRecord[];
        changeCards?: LessonChangeCard[];
        labId?: string | null;
      },
    ): Promise<TurnRecord | null> {
      const [updated] = await db
        .update(learningTurns)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(eq(learningTurns.id, turnId))
        .returning();
      return updated ? mapTurnRow(updated) : null;
    },

    /**
     * 按 UUID 读取单条回合记录；传入 `userId` 时强校验所属会话归属。
     * @param turnId 回合 UUID
     * @param userId 可选当前登录用户 UUID
     * @returns
     */
    async getTurnById(turnId: string, userId?: string): Promise<TurnRecord | null> {
      if (!userId) {
        const rows = await db
          .select()
          .from(learningTurns)
          .where(eq(learningTurns.id, turnId))
          .limit(1);
        const row = rows[0];
        return row ? mapTurnRow(row) : null;
      }

      const rows = await db
        .select({ turn: learningTurns })
        .from(learningTurns)
        .innerJoin(learningSessions, eq(learningTurns.sessionId, learningSessions.id))
        .where(and(eq(learningTurns.id, turnId), eq(learningSessions.userId, userId)))
        .limit(1);
      const row = rows[0];
      return row ? mapTurnRow(row.turn) : null;
    },

    /**
     * 持久化一个新的交互式 HTML/Canvas 课件并自动设为会话当前活跃课件。
     * @param input 课件字段
     * @returns
     */
    async createLab(input: {
      sessionId: string;
      turnId?: string | null;
      title: string;
      sectionId?: string;
      objective: string;
      prompt: string;
      html: string;
      status?: InteractiveLabStatus;
      maxRepairs?: number;
      /** 生成失败时提供给学习者的原因 */
      lastError?: string | null;
    }): Promise<InteractiveLab> {
      return db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(interactiveLabs)
          .values({
            sessionId: input.sessionId,
            turnId: input.turnId ?? null,
            title: input.title,
            sectionId: input.sectionId ?? 'lab',
            objective: input.objective,
            prompt: input.prompt,
            html: input.html,
            maxRepairs: input.maxRepairs ?? 2,
            status: input.status ?? 'ready',
            lastError: input.lastError ?? null,
          })
          .returning();
        if (!inserted) throw new Error('Failed to create interactive lab');

        await tx
          .update(learningSessions)
          .set({ activeLabId: inserted.id, updatedAt: new Date() })
          .where(eq(learningSessions.id, input.sessionId));

        return mapLabRow(inserted);
      });
    },

    /**
     * 仅当课件属于指定学习会话时，原地覆写其 HTML 并重置历史修复计数；
     * 课件不存在或属于其他会话时返回 null，不泄露其内容。
     * @param input 目标课件 ID、当前会话 ID、完整新 HTML 与可选修改摘要
     * @returns
     */
    async replaceLabHtmlInSession(input: {
      labId: string;
      sessionId: string;
      html: string;
      changeSummary?: string;
    }): Promise<InteractiveLab | null> {
      return replaceLabHtmlScoped(input);
    },

    /**
     * 按 UUID 读取指定学习会话内的交互课件；课件不存在或不属于该会话时返回 null。
     * @param labId 课件 UUID
     * @param sessionId 学习会话 UUID
     * @returns
     */
    async getLabByIdInSession(labId: string, sessionId: string): Promise<InteractiveLab | null> {
      const rows = await db
        .select()
        .from(interactiveLabs)
        .where(and(eq(interactiveLabs.id, labId), eq(interactiveLabs.sessionId, sessionId)))
        .limit(1);
      const row = rows[0];
      return row ? mapLabRow(row) : null;
    },

    /**
     * 按 UUID 读取单个交互课件；传入 `userId` 时强校验所属会话归属。
     * @param labId 课件 UUID
     * @param userId 可选当前登录用户 UUID
     * @returns
     */
    async getLabById(labId: string, userId?: string): Promise<InteractiveLab | null> {
      if (!userId) {
        const rows = await db
          .select()
          .from(interactiveLabs)
          .where(eq(interactiveLabs.id, labId))
          .limit(1);
        const row = rows[0];
        return row ? mapLabRow(row) : null;
      }

      const rows = await db
        .select({ lab: interactiveLabs })
        .from(interactiveLabs)
        .innerJoin(learningSessions, eq(interactiveLabs.sessionId, learningSessions.id))
        .where(and(eq(interactiveLabs.id, labId), eq(learningSessions.userId, userId)))
        .limit(1);
      const row = rows[0];
      return row ? mapLabRow(row.lab) : null;
    },

    /**
     * 读取指定会话中的课件，供导师工具迭代现有产物。
     * @param sessionId 会话 UUID
     * @param labId 课件 UUID
     * @returns 不存在或属于其他会话时返回 null
     */
    async getSessionLab(sessionId: string, labId: string): Promise<InteractiveLab | null> {
      const [lab] = await db
        .select()
        .from(interactiveLabs)
        .where(and(eq(interactiveLabs.id, labId), eq(interactiveLabs.sessionId, sessionId)));
      return lab ? mapLabRow(lab) : null;
    },

    /**
     * 更新交互课件的 HTML、画布快照、修复计数或运行状态。
     * @param labId 课件 UUID
     * @param patch 待更新字段
     * @returns
     */
    async updateLab(
      labId: string,
      patch: {
        title?: string;
        sectionId?: string;
        objective?: string;
        prompt?: string;
        html?: string;
        snapshot?: BridgeSnapshot | null;
        repairCount?: number;
        status?: InteractiveLabStatus;
        lastError?: string | null;
      },
    ): Promise<InteractiveLab> {
      const [updated] = await db
        .update(interactiveLabs)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(eq(interactiveLabs.id, labId))
        .returning();
      if (!updated) throw new LabNotFoundError(labId);
      return mapLabRow(updated);
    },
  };
}

/** 学习会话与交互课件仓储实例类型 */
export type SessionRepository = ReturnType<typeof createSessionRepository>;
