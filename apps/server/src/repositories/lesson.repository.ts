import type {
  LessonChangeKind,
  LessonCitation,
  LessonDocument,
  LessonSection,
  LessonStatus,
} from '@code-tutor/shared';
import { eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { lessonDocuments } from '../db/schema.js';

/** 当会话尚无活教材文档或目标章节不存在时抛出的领域异常 */
export class LessonNotFoundError extends Error {
  /** 机器可读错误码 */
  readonly code = 'LESSON_NOT_FOUND';

  constructor(message = '未找到对应的活教材文档或目标章节。') {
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
    status: toLessonStatus(row.status),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** 创建或原地更新活教材主文档的入参 */
export interface SaveLessonInput {
  /** 所属学习会话 UUID */
  sessionId: string;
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
  /** 文档状态（默认 ready） */
  status?: LessonStatus;
}

/**
 * 创建基于 PostgreSQL + Drizzle ORM 的活教材主文档仓储（原地演进，无历史快照）。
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
     * 创建或原地覆写指定会话的活教材主文档记录。
     * @param input 活教材文档内容
     * @returns 持久化后的最新活教材文档
     */
    async saveLesson(input: SaveLessonInput): Promise<LessonDocument> {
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

        return mapLessonRow(saved);
      });
    },

    /**
     * 对活教材执行原子化章节局部 Patch（严禁覆写未涉及章节），原地更新当前主表记录。
     * @param input 局部编辑操作、目标章节与可选增量来源引用
     * @returns 更新后的活教材文档、受影响章节 ID 列表与变更类型
     */
    async patchLesson(input: {
      sessionId: string;
      operation: 'update_section' | 'insert_section' | 'append_to_section' | 'remove_section';
      sectionId: string;
      afterSectionId?: string;
      title?: string;
      level?: 1 | 2 | 3;
      markdown?: string;
      citations?: LessonCitation[];
    }): Promise<{
      lesson: LessonDocument;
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

      const lesson = await this.saveLesson({
        sessionId: input.sessionId,
        title: existing.title,
        subtitle: existing.subtitle ?? null,
        discipline: existing.discipline ?? null,
        sections: nextSections,
        citations: nextCitations,
        status: 'ready',
      });

      return {
        lesson,
        affectedSectionIds,
        changeKind,
      };
    },
  };
}

/** 活教材文档仓储实例类型 */
export type LessonRepository = ReturnType<typeof createLessonRepository>;
