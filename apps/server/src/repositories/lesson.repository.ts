import type {
  LessonChangeKind,
  LessonCitation,
  LessonDocument,
  LessonRevisionSummary,
  LessonSection,
  LessonStatus,
} from '@code-tutor/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { lessonDocuments, lessonRevisions } from '../db/schema.js';

/** 当会话尚无活教材文档或目标修订版本不存在时抛出的领域异常 */
export class LessonNotFoundError extends Error {
  /** 机器可读错误码 */
  readonly code = 'LESSON_NOT_FOUND';

  constructor(message = '未找到对应的活教材文档或修订版本。') {
    super(message);
    this.name = 'LessonNotFoundError';
  }
}

/**
 * 将数据库存储的原始状态字符串归一化为合法的 `LessonStatus` 枚举值。
 * @param raw 数据库原始状态字段值
 * @returns 合法的活教材状态（未知值兜底为 `ready`）
 */
export function toLessonStatus(raw: string): LessonStatus {
  if (
    raw === 'idle' ||
    raw === 'researching' ||
    raw === 'streaming' ||
    raw === 'ready' ||
    raw === 'error'
  ) {
    return raw;
  }
  return 'ready';
}

/**
 * 将数据库存储的原始变更类型字符串归一化为合法的 `LessonChangeKind` 枚举值。
 * @param raw 数据库原始变更类型字段值
 * @returns 合法的活教材变更类型（未知值兜底为 `updated`）
 */
export function toChangeKind(raw: string): LessonChangeKind {
  if (
    raw === 'created' ||
    raw === 'updated' ||
    raw === 'appended' ||
    raw === 'inserted' ||
    raw === 'removed' ||
    raw === 'undone'
  ) {
    return raw;
  }
  return 'updated';
}

/**
 * 将 `lesson_documents` 数据库行映射为前端与 API 共用的 `LessonDocument` 领域对象。
 * @param row Drizzle 查询返回的活教材表行记录
 * @returns
 */
export function mapLessonRow(row: typeof lessonDocuments.$inferSelect): LessonDocument {
  return {
    id: row.id,
    sessionId: row.sessionId,
    title: row.title,
    ...(row.subtitle ? { subtitle: row.subtitle } : {}),
    ...(row.discipline ? { discipline: row.discipline } : {}),
    sections: row.sections ?? [],
    citations: row.citations ?? [],
    version: row.version,
    status: toLessonStatus(row.status),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 将 `lesson_revisions` 数据库行映射为精简的 `LessonRevisionSummary` 摘要对象。
 * @param row Drizzle 查询返回的修订快照表行记录
 * @returns
 */
export function mapRevisionSummary(
  row: typeof lessonRevisions.$inferSelect,
): LessonRevisionSummary {
  return {
    id: row.id,
    version: row.version,
    summary: row.summary,
    affectedSectionIds: row.affectedSectionIds ?? [],
    changeKind: toChangeKind(row.changeKind),
    turnId: row.turnId ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** 创建或覆盖初版活教材文档的入参 */
export interface SaveLessonInput {
  /** 所属学习会话 UUID */
  sessionId: string;
  /** 触发写入的助手回合 UUID */
  turnId?: string | null;
  /** 活教材主标题 */
  title: string;
  /** 可选副标题 */
  subtitle?: string | null;
  /** 可选学科分类 */
  discipline?: string | null;
  /** 结构化章节数组 */
  sections: LessonSection[];
  /** 参考来源清单 */
  citations: LessonCitation[];
  /** 变更摘要说明 */
  summary: string;
  /** 受影响的章节 sectionId 列表 */
  affectedSectionIds: string[];
  /** 变更动作类型 */
  changeKind: LessonChangeKind;
  /** 文档状态（默认 ready） */
  status?: LessonStatus;
}

/**
 * 创建基于 PostgreSQL + Drizzle ORM 的活教材文档与修订快照仓储。
 * @param database PostgreSQL 客户端实例
 * @returns
 */
export function createLessonRepository(database: DatabaseClient) {
  const { db } = database;

  return {
    /**
     * 读取指定会话的当前主活教材文档；无则返回 null。
     * @param sessionId 会话 UUID
     * @returns
     */
    async getBySessionId(sessionId: string): Promise<LessonDocument | null> {
      const rows = await db
        .select()
        .from(lessonDocuments)
        .where(eq(lessonDocuments.sessionId, sessionId))
        .limit(1);
      const row = rows[0];
      return row ? mapLessonRow(row) : null;
    },

    /**
     * 按版本号倒序列出指定会话活教材的修订历史摘要。
     * @param sessionId 会话 UUID
     * @returns
     */
    async listRevisions(sessionId: string): Promise<LessonRevisionSummary[]> {
      const rows = await db
        .select()
        .from(lessonRevisions)
        .where(eq(lessonRevisions.sessionId, sessionId))
        .orderBy(desc(lessonRevisions.version));
      return rows.map(mapRevisionSummary);
    },

    /**
     * 在单事务中创建或推进活教材版本，并同步写入修订快照供一键撤销与回溯。
     * @param input 活教材写入内容与变更元信息
     * @returns 更新后的活教材文档与新生成的修订摘要
     */
    async saveLessonWithRevision(
      input: SaveLessonInput,
    ): Promise<{ lesson: LessonDocument; revision: LessonRevisionSummary }> {
      return db.transaction(async (tx) => {
        const existingRows = await tx
          .select()
          .from(lessonDocuments)
          .where(eq(lessonDocuments.sessionId, input.sessionId))
          .limit(1);
        const existing = existingRows[0];
        const now = new Date();

        let saved: typeof lessonDocuments.$inferSelect | undefined;
        if (!existing) {
          const [inserted] = await tx
            .insert(lessonDocuments)
            .values({
              sessionId: input.sessionId,
              title: input.title,
              subtitle: input.subtitle ?? null,
              discipline: input.discipline ?? null,
              sections: input.sections,
              citations: input.citations,
              version: 1,
              status: input.status ?? 'ready',
              updatedAt: now,
            })
            .returning();
          saved = inserted;
        } else {
          const [updated] = await tx
            .update(lessonDocuments)
            .set({
              title: input.title,
              subtitle: input.subtitle ?? existing.subtitle,
              discipline: input.discipline ?? existing.discipline,
              sections: input.sections,
              citations: input.citations,
              version: existing.version + 1,
              status: input.status ?? 'ready',
              updatedAt: now,
            })
            .where(eq(lessonDocuments.id, existing.id))
            .returning();
          saved = updated;
        }

        if (!saved) {
          throw new Error('Failed to persist lesson document');
        }

        const [revisionRow] = await tx
          .insert(lessonRevisions)
          .values({
            lessonId: saved.id,
            sessionId: input.sessionId,
            turnId: input.turnId ?? null,
            version: saved.version,
            title: saved.title,
            subtitle: saved.subtitle,
            discipline: saved.discipline,
            sections: saved.sections,
            citations: saved.citations,
            summary: input.summary,
            affectedSectionIds: input.affectedSectionIds,
            changeKind: input.changeKind,
            createdAt: now,
          })
          .returning();

        if (!revisionRow) {
          throw new Error('Failed to persist lesson revision');
        }

        return {
          lesson: mapLessonRow(saved),
          revision: mapRevisionSummary(revisionRow),
        };
      });
    },

    /**
     * 对活教材执行原子化章节局部 Patch（严禁覆写未涉及章节），并自动保存修订快照。
     * @param input 局部编辑操作、目标章节与可选增量来源引用
     * @returns 更新后的活教材文档、新修订摘要与受影响章节 ID 列表
     */
    async patchLesson(input: {
      sessionId: string;
      turnId?: string | null;
      operation: 'update_section' | 'insert_section' | 'append_to_section' | 'remove_section';
      sectionId: string;
      afterSectionId?: string;
      title?: string;
      level?: 1 | 2 | 3;
      markdown?: string;
      citations?: LessonCitation[];
      summary: string;
    }): Promise<{
      lesson: LessonDocument;
      revision: LessonRevisionSummary;
      affectedSectionIds: string[];
      changeKind: LessonChangeKind;
    }> {
      const existing = await this.getBySessionId(input.sessionId);
      if (!existing) {
        throw new LessonNotFoundError(`会话 ${input.sessionId} 尚无活教材文档，请先创建初版教材`);
      }

      const nextSections: LessonSection[] = [...existing.sections];
      let changeKind: LessonChangeKind = 'updated';
      let affectedSectionIds: string[] = [input.sectionId];

      if (input.operation === 'update_section') {
        const idx = nextSections.findIndex((s) => s.sectionId === input.sectionId);
        if (idx < 0) {
          throw new LessonNotFoundError(`未找到目标章节：${input.sectionId}`);
        }
        const target = nextSections[idx]!;
        nextSections[idx] = {
          ...target,
          ...(input.title ? { title: input.title } : {}),
          ...(input.level ? { level: input.level } : {}),
          markdown: input.markdown ?? target.markdown,
        };
        changeKind = 'updated';
      } else if (input.operation === 'append_to_section') {
        const idx = nextSections.findIndex((s) => s.sectionId === input.sectionId);
        if (idx < 0) {
          throw new LessonNotFoundError(`未找到目标章节：${input.sectionId}`);
        }
        const target = nextSections[idx]!;
        const addition = (input.markdown ?? '').trim();
        nextSections[idx] = {
          ...target,
          markdown: addition ? `${target.markdown.trimEnd()}\n\n${addition}` : target.markdown,
        };
        changeKind = 'appended';
      } else if (input.operation === 'insert_section') {
        const newSection: LessonSection = {
          sectionId: input.sectionId,
          title: input.title ?? input.sectionId,
          level: input.level ?? 2,
          markdown: input.markdown ?? '',
        };
        if (input.afterSectionId) {
          const afterIdx = nextSections.findIndex((s) => s.sectionId === input.afterSectionId);
          if (afterIdx >= 0) {
            nextSections.splice(afterIdx + 1, 0, newSection);
          } else {
            nextSections.push(newSection);
          }
        } else {
          nextSections.push(newSection);
        }
        changeKind = 'inserted';
      } else if (input.operation === 'remove_section') {
        const idx = nextSections.findIndex((s) => s.sectionId === input.sectionId);
        if (idx < 0) {
          throw new LessonNotFoundError(`未找到待删除章节：${input.sectionId}`);
        }
        if (nextSections.length <= 1) {
          throw new Error('活教材至少需保留 1 个章节');
        }
        nextSections.splice(idx, 1);
        changeKind = 'removed';
        affectedSectionIds = [];
      }

      // 增量合并新增参考来源（按 URL 去重）
      const nextCitations: LessonCitation[] = [...existing.citations];
      const existingUrls = new Set(nextCitations.map((c) => c.url));
      let nextIndex = nextCitations.reduce((max, item) => Math.max(max, item.index), 0) + 1;
      for (const cit of input.citations ?? []) {
        if (!existingUrls.has(cit.url)) {
          existingUrls.add(cit.url);
          nextCitations.push({
            index: cit.index >= nextIndex ? cit.index : nextIndex,
            title: cit.title,
            url: cit.url,
            domain: cit.domain,
            ...(cit.snippet ? { snippet: cit.snippet } : {}),
          });
          nextIndex = Math.max(nextIndex, cit.index) + 1;
        }
      }

      const saved = await this.saveLessonWithRevision({
        sessionId: input.sessionId,
        turnId: input.turnId ?? null,
        title: existing.title,
        subtitle: existing.subtitle ?? null,
        discipline: existing.discipline ?? null,
        sections: nextSections,
        citations: nextCitations,
        summary: input.summary,
        affectedSectionIds,
        changeKind,
        status: 'ready',
      });

      return {
        ...saved,
        affectedSectionIds,
        changeKind,
      };
    },

    /**
     * 恢复活教材至指定历史版本号（若未传目标版本号则默认回退到上一版本），并写入新的 `undone` 快照保证历史可审计。
     * @param sessionId 会话 UUID
     * @param targetVersion 可选目标历史版本号
     * @returns 恢复后的活教材文档与修订摘要
     */
    async restoreRevision(
      sessionId: string,
      targetVersion?: number,
    ): Promise<{
      lesson: LessonDocument;
      revision: LessonRevisionSummary;
      affectedSectionIds: string[];
    }> {
      return db.transaction(async (tx) => {
        const currentRows = await tx
          .select()
          .from(lessonDocuments)
          .where(eq(lessonDocuments.sessionId, sessionId))
          .limit(1);
        const current = currentRows[0];
        if (!current) {
          throw new LessonNotFoundError(`会话 ${sessionId} 尚无活教材文档`);
        }

        if (targetVersion === undefined) {
          const latestRevRows = await tx
            .select()
            .from(lessonRevisions)
            .where(
              and(
                eq(lessonRevisions.lessonId, current.id),
                eq(lessonRevisions.version, current.version),
              ),
            )
            .limit(1);
          const latestRev = latestRevRows[0];
          if (latestRev && toChangeKind(latestRev.changeKind) === 'undone') {
            throw new LessonNotFoundError(
              '当前修订已撤销，无待撤销修改；如需切换其他快照请从修订历史选择。',
            );
          }
        }

        const targetVer = targetVersion ?? current.version - 1;
        if (targetVer < 1) {
          throw new LessonNotFoundError('当前已是最初版本，无法继续撤销');
        }

        const snapRows = await tx
          .select()
          .from(lessonRevisions)
          .where(
            and(eq(lessonRevisions.lessonId, current.id), eq(lessonRevisions.version, targetVer)),
          )
          .limit(1);
        const snap = snapRows[0];
        if (!snap) {
          throw new LessonNotFoundError(`未找到活教材版本 v${targetVer}`);
        }

        const now = new Date();
        const nextVersion = current.version + 1;
        const [updated] = await tx
          .update(lessonDocuments)
          .set({
            title: snap.title,
            subtitle: snap.subtitle,
            discipline: snap.discipline,
            sections: snap.sections,
            citations: snap.citations,
            version: nextVersion,
            status: 'ready',
            updatedAt: now,
          })
          .where(eq(lessonDocuments.id, current.id))
          .returning();

        if (!updated) {
          throw new Error('Failed to restore lesson revision');
        }

        const affectedSectionIds = snap.sections.map((s) => s.sectionId);
        const [revisionRow] = await tx
          .insert(lessonRevisions)
          .values({
            lessonId: current.id,
            sessionId,
            turnId: null,
            version: nextVersion,
            title: snap.title,
            subtitle: snap.subtitle,
            discipline: snap.discipline,
            sections: snap.sections,
            citations: snap.citations,
            summary: `已撤销并恢复至 v${targetVer} 内容`,
            affectedSectionIds,
            changeKind: 'undone',
            createdAt: now,
          })
          .returning();

        if (!revisionRow) {
          throw new Error('Failed to record undo revision');
        }

        return {
          lesson: mapLessonRow(updated),
          revision: mapRevisionSummary(revisionRow),
          affectedSectionIds,
        };
      });
    },
  };
}

/** 活教材文档仓储实例类型 */
export type LessonRepository = ReturnType<typeof createLessonRepository>;
