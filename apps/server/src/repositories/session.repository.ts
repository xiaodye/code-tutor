import type {
  BridgeSnapshot,
  CreateSessionInput,
  InteractiveLab,
  InteractiveLabStatus,
  InteractiveLabVersionSummary,
  LearningSession,
  LessonChangeCard,
  LessonSelectionQuote,
  MilestoneKind,
  ModelProvider,
  ResearchStepRecord,
  SessionDetailResponse,
  TurnRecord,
  TurnStatus,
  TurnToolCallRecord,
} from '@code-tutor/shared';
import { asc, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import {
  interactiveLabs,
  interactiveLabVersions,
  learningSessions,
  learningTurns,
  lessonDocuments,
  lessonRevisions,
} from '../db/schema.js';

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

function toProvider(raw: string | null): ModelProvider | null {
  if (
    raw === 'openai' ||
    raw === 'anthropic' ||
    raw === 'gemini' ||
    raw === 'deepseek' ||
    raw === 'ollama'
  ) {
    return raw;
  }
  return null;
}

function toTurnRole(raw: string): TurnRecord['role'] {
  if (raw === 'user' || raw === 'assistant' || raw === 'milestone') return raw;
  return 'assistant';
}

function toTurnStatus(raw: string): TurnStatus {
  if (raw === 'streaming' || raw === 'completed' || raw === 'aborted' || raw === 'error') {
    return raw;
  }
  return 'completed';
}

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

function toLabStatus(raw: string): InteractiveLabStatus {
  if (raw === 'generating' || raw === 'ready' || raw === 'healing' || raw === 'failed') return raw;
  return 'ready';
}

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

function mapLabVersionSummary(
  row: typeof interactiveLabVersions.$inferSelect,
): InteractiveLabVersionSummary {
  return {
    id: row.id,
    labId: row.labId,
    version: row.version,
    summary: row.summary,
    turnId: row.turnId ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapLabRow(
  row: typeof interactiveLabs.$inferSelect,
  versions?: InteractiveLabVersionSummary[],
): InteractiveLab {
  return {
    id: row.id,
    sessionId: row.sessionId,
    turnId: row.turnId ?? null,
    title: row.title,
    sectionId: row.sectionId || 'lab',
    version: row.version || 1,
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
    ...(versions ? { versions } : {}),
  };
}

/**
 * 创建基于 PostgreSQL + Drizzle ORM 的学习会话、回合消息与交互课件仓储。
 * @param database PostgreSQL 客户端实例
 * @returns
 */
export function createSessionRepository(database: DatabaseClient) {
  const { db } = database;

  return {
    /**
     * 按最近更新时间倒序列出全部学习会话。
     * @returns
     */
    async listSessions(): Promise<LearningSession[]> {
      const rows = await db
        .select()
        .from(learningSessions)
        .orderBy(desc(learningSessions.updatedAt));
      return rows.map(mapSessionRow);
    },

    /**
     * 创建一个新的学习会话。
     * @param input 会话初始标题与模型绑定信息
     * @returns
     */
    async createSession(input: CreateSessionInput): Promise<LearningSession> {
      const [inserted] = await db
        .insert(learningSessions)
        .values({
          title: input.title,
          modelProvider: input.modelProvider ?? null,
          modelName: input.modelName ?? null,
        })
        .returning();
      if (!inserted) throw new Error('Failed to create learning session');
      return mapSessionRow(inserted);
    },

    /**
     * 按 UUID 读取单个会话基础信息；不存在时返回 null。
     * @param id 会话 UUID
     * @returns
     */
    async getSessionById(id: string): Promise<LearningSession | null> {
      const rows = await db
        .select()
        .from(learningSessions)
        .where(eq(learningSessions.id, id))
        .limit(1);
      const row = rows[0];
      return row ? mapSessionRow(row) : null;
    },

    /**
     * 读取会话详情（含按时间正序排列的全部历史回合与所有历史交互课件）。
     * @param id 会话 UUID
     * @returns
     */
    async getSessionDetail(id: string): Promise<SessionDetailResponse> {
      const session = await this.getSessionById(id);
      if (!session) throw new SessionNotFoundError(id);

      const [turnRows, labRows, labVersionRows, lessonRows, revisionRows] = await Promise.all([
        db
          .select()
          .from(learningTurns)
          .where(eq(learningTurns.sessionId, id))
          .orderBy(asc(learningTurns.createdAt)),
        db
          .select()
          .from(interactiveLabs)
          .where(eq(interactiveLabs.sessionId, id))
          .orderBy(desc(interactiveLabs.createdAt)),
        db
          .select()
          .from(interactiveLabVersions)
          .where(eq(interactiveLabVersions.sessionId, id))
          .orderBy(desc(interactiveLabVersions.version)),
        db.select().from(lessonDocuments).where(eq(lessonDocuments.sessionId, id)).limit(1),
        db
          .select()
          .from(lessonRevisions)
          .where(eq(lessonRevisions.sessionId, id))
          .orderBy(desc(lessonRevisions.version)),
      ]);

      const versionsByLab = new Map<string, InteractiveLabVersionSummary[]>();
      for (const vr of labVersionRows) {
        const list = versionsByLab.get(vr.labId) ?? [];
        list.push(mapLabVersionSummary(vr));
        versionsByLab.set(vr.labId, list);
      }

      const lessonRow = lessonRows[0];
      return {
        session,
        turns: turnRows.map(mapTurnRow),
        labs: labRows.map((row) => mapLabRow(row, versionsByLab.get(row.id) ?? [])),
        lesson: lessonRow
          ? {
              id: lessonRow.id,
              sessionId: lessonRow.sessionId,
              title: lessonRow.title,
              ...(lessonRow.subtitle ? { subtitle: lessonRow.subtitle } : {}),
              ...(lessonRow.discipline ? { discipline: lessonRow.discipline } : {}),
              sections: lessonRow.sections ?? [],
              citations: lessonRow.citations ?? [],
              version: lessonRow.version,
              status:
                lessonRow.status === 'idle' ||
                lessonRow.status === 'researching' ||
                lessonRow.status === 'streaming' ||
                lessonRow.status === 'ready' ||
                lessonRow.status === 'error'
                  ? lessonRow.status
                  : 'ready',
              updatedAt: lessonRow.updatedAt.toISOString(),
            }
          : null,
        lessonRevisions: revisionRows.map((rev) => ({
          id: rev.id,
          version: rev.version,
          summary: rev.summary,
          affectedSectionIds: rev.affectedSectionIds ?? [],
          changeKind:
            rev.changeKind === 'created' ||
            rev.changeKind === 'updated' ||
            rev.changeKind === 'appended' ||
            rev.changeKind === 'inserted' ||
            rev.changeKind === 'removed' ||
            rev.changeKind === 'undone'
              ? rev.changeKind
              : 'updated',
          turnId: rev.turnId ?? null,
          createdAt: rev.createdAt.toISOString(),
        })),
      };
    },

    /**
     * 更新会话的活跃课件、模型记录或标题。
     * @param id 会话 UUID
     * @param patch 需要更新的字段子集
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
    ): Promise<LearningSession> {
      const [updated] = await db
        .update(learningSessions)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(eq(learningSessions.id, id))
        .returning();
      if (!updated) throw new SessionNotFoundError(id);
      return mapSessionRow(updated);
    },

    /**
     * 按 UUID 删除学习会话（由数据库外键级联清理关联回合与交互课件）。
     * @param id 会话 UUID
     * @returns 是否命中并成功删除
     */
    async deleteSession(id: string): Promise<boolean> {
      const deleted = await db
        .delete(learningSessions)
        .where(eq(learningSessions.id, id))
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
     * 按 UUID 读取单条回合记录。
     * @param turnId 回合 UUID
     * @returns
     */
    async getTurnById(turnId: string): Promise<TurnRecord | null> {
      const rows = await db
        .select()
        .from(learningTurns)
        .where(eq(learningTurns.id, turnId))
        .limit(1);
      const row = rows[0];
      return row ? mapTurnRow(row) : null;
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
      version?: number;
      maxRepairs?: number;
    }): Promise<InteractiveLab> {
      return db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(interactiveLabs)
          .values({
            sessionId: input.sessionId,
            turnId: input.turnId ?? null,
            title: input.title,
            sectionId: input.sectionId ?? 'lab',
            version: input.version ?? 1,
            objective: input.objective,
            prompt: input.prompt,
            html: input.html,
            maxRepairs: input.maxRepairs ?? 2,
            status: input.status ?? 'ready',
          })
          .returning();
        if (!inserted) throw new Error('Failed to create interactive lab');

        await tx
          .update(learningSessions)
          .set({ activeLabId: inserted.id, updatedAt: new Date() })
          .where(eq(learningSessions.id, input.sessionId));

        let versions: InteractiveLabVersionSummary[] = [];
        if (input.html && (input.status ?? 'ready') === 'ready') {
          const [ver] = await tx
            .insert(interactiveLabVersions)
            .values({
              labId: inserted.id,
              sessionId: input.sessionId,
              turnId: input.turnId ?? null,
              version: input.version ?? 1,
              html: input.html,
              summary: '初版交互实验',
            })
            .returning();
          if (ver) versions = [mapLabVersionSummary(ver)];
        }

        return mapLabRow(inserted, versions);
      });
    },

    /**
     * 为交互课件写入新版本快照（用于原地增量迭代或首次异步构建完成后落盘 v1）并重置自修复计数。
     * @param input 课件 ID、新 HTML、变更说明与可选回合 ID
     * @returns
     */
    async appendLabVersion(input: {
      labId: string;
      turnId?: string | null;
      html: string;
      summary: string;
      incrementVersion: boolean;
      promptAppend?: string;
    }): Promise<InteractiveLab> {
      return db.transaction(async (tx) => {
        const currentRows = await tx
          .select()
          .from(interactiveLabs)
          .where(eq(interactiveLabs.id, input.labId))
          .limit(1);
        const current = currentRows[0];
        if (!current) throw new LabNotFoundError(input.labId);

        const nextVersion = input.incrementVersion ? current.version + 1 : current.version || 1;
        const nextPrompt = input.promptAppend
          ? `${current.prompt}\n[增量迭代] ${input.promptAppend}`.trim()
          : current.prompt;

        const [updated] = await tx
          .update(interactiveLabs)
          .set({
            html: input.html,
            version: nextVersion,
            prompt: nextPrompt,
            status: 'ready',
            repairCount: 0,
            lastError: null,
            updatedAt: new Date(),
          })
          .where(eq(interactiveLabs.id, input.labId))
          .returning();
        if (!updated) throw new LabNotFoundError(input.labId);

        await tx.insert(interactiveLabVersions).values({
          labId: current.id,
          sessionId: current.sessionId,
          turnId: input.turnId ?? null,
          version: nextVersion,
          html: input.html,
          summary: input.summary,
        });

        const versionRows = await tx
          .select()
          .from(interactiveLabVersions)
          .where(eq(interactiveLabVersions.labId, current.id))
          .orderBy(desc(interactiveLabVersions.version));

        return mapLabRow(updated, versionRows.map(mapLabVersionSummary));
      });
    },

    /**
     * 按版本号倒序列出指定交互课件的全部历史版本摘要。
     * @param labId 课件 UUID
     * @returns
     */
    async listLabVersions(labId: string): Promise<InteractiveLabVersionSummary[]> {
      const rows = await db
        .select()
        .from(interactiveLabVersions)
        .where(eq(interactiveLabVersions.labId, labId))
        .orderBy(desc(interactiveLabVersions.version));
      return rows.map(mapLabVersionSummary);
    },

    /**
     * 将交互课件回退或切换到指定的历史版本 HTML（未指定版本号时默认回退至上一版本）。
     * @param labId 课件 UUID
     * @param targetVersion 可选目标历史版本号
     * @returns
     */
    async restoreLabVersion(labId: string, targetVersion?: number): Promise<InteractiveLab> {
      return db.transaction(async (tx) => {
        const currentRows = await tx
          .select()
          .from(interactiveLabs)
          .where(eq(interactiveLabs.id, labId))
          .limit(1);
        const current = currentRows[0];
        if (!current) throw new LabNotFoundError(labId);

        const versionRows = await tx
          .select()
          .from(interactiveLabVersions)
          .where(eq(interactiveLabVersions.labId, labId))
          .orderBy(desc(interactiveLabVersions.version));

        if (versionRows.length === 0) {
          throw new LabNotFoundError(`课件 ${labId} 暂无历史版本快照`);
        }

        const resolvedTarget =
          targetVersion ??
          versionRows.find((v) => v.version < current.version)?.version ??
          versionRows[0]!.version;

        const targetRow = versionRows.find((v) => v.version === resolvedTarget);
        if (!targetRow) {
          throw new LabNotFoundError(`未找到课件版本 v${resolvedTarget}`);
        }

        const [updated] = await tx
          .update(interactiveLabs)
          .set({
            html: targetRow.html,
            version: targetRow.version,
            status: 'ready',
            repairCount: 0,
            lastError: null,
            updatedAt: new Date(),
          })
          .where(eq(interactiveLabs.id, labId))
          .returning();
        if (!updated) throw new LabNotFoundError(labId);

        return mapLabRow(updated, versionRows.map(mapLabVersionSummary));
      });
    },

    /**
     * 按 UUID 读取单个交互课件。
     * @param labId 课件 UUID
     * @returns
     */
    async getLabById(labId: string): Promise<InteractiveLab | null> {
      const rows = await db
        .select()
        .from(interactiveLabs)
        .where(eq(interactiveLabs.id, labId))
        .limit(1);
      const row = rows[0];
      return row ? mapLabRow(row) : null;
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
        version?: number;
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
