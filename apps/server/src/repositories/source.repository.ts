import type { SourceKind, SourceWorkspace, SourceWorkspaceStatus } from '@code-tutor/shared';
import { desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { learningSessions, sourceWorkspaces } from '../db/schema.js';

/** 当请求的源码工作区不存在时抛出的领域异常 */
export class WorkspaceNotFoundError extends Error {
  /** 机器可读错误码 */
  readonly code = 'WORKSPACE_NOT_FOUND';

  constructor(id: string) {
    super(`未找到源码工作区：${id}`);
    this.name = 'WorkspaceNotFoundError';
  }
}

function toKind(raw: string): SourceKind {
  return raw === 'github' ? 'github' : 'local';
}

function toStatus(raw: string): SourceWorkspaceStatus {
  if (raw === 'queued' || raw === 'cloning' || raw === 'ready' || raw === 'failed') {
    return raw;
  }
  return 'ready';
}

function mapWorkspaceRow(row: typeof sourceWorkspaces.$inferSelect): SourceWorkspace {
  return {
    id: row.id,
    sessionId: row.sessionId ?? null,
    name: row.name,
    kind: toKind(row.kind),
    rootPath: row.rootPath ?? null,
    repoUrl: row.repoUrl ?? null,
    branch: row.branch ?? null,
    status: toStatus(row.status),
    errorMessage: row.errorMessage ?? null,
    jobId: row.jobId ?? null,
    fileCount: row.fileCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 创建基于 PostgreSQL + Drizzle ORM 的源码工作区仓储。
 * @param database PostgreSQL 客户端实例
 * @returns
 */
export function createSourceRepository(database: DatabaseClient) {
  const { db } = database;

  return {
    /**
     * 按最近更新时间倒序列出全部源码工作区。
     * @returns
     */
    async listWorkspaces(): Promise<SourceWorkspace[]> {
      const rows = await db
        .select()
        .from(sourceWorkspaces)
        .orderBy(desc(sourceWorkspaces.updatedAt));
      return rows.map(mapWorkspaceRow);
    },

    /**
     * 按 UUID 读取单个源码工作区；不存在时返回 null。
     * @param id 工作区 UUID
     * @returns
     */
    async getWorkspaceById(id: string): Promise<SourceWorkspace | null> {
      const rows = await db
        .select()
        .from(sourceWorkspaces)
        .where(eq(sourceWorkspaces.id, id))
        .limit(1);
      const row = rows[0];
      return row ? mapWorkspaceRow(row) : null;
    },

    /**
     * 新建源码工作区记录，若传入 `sessionId` 则自动设为该会话的活跃工作区。
     * @param input 工作区创建参数
     * @returns
     */
    async createWorkspace(input: {
      sessionId?: string | null;
      name: string;
      kind: SourceKind;
      rootPath?: string | null;
      repoUrl?: string | null;
      branch?: string | null;
      status: SourceWorkspaceStatus;
      jobId?: string | null;
      fileCount?: number;
    }): Promise<SourceWorkspace> {
      return db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(sourceWorkspaces)
          .values({
            sessionId: input.sessionId ?? null,
            name: input.name,
            kind: input.kind,
            rootPath: input.rootPath ?? null,
            repoUrl: input.repoUrl ?? null,
            branch: input.branch ?? null,
            status: input.status,
            jobId: input.jobId ?? null,
            fileCount: input.fileCount ?? 0,
          })
          .returning();
        if (!inserted) throw new Error('Failed to insert source workspace');

        if (input.sessionId) {
          await tx
            .update(learningSessions)
            .set({ activeWorkspaceId: inserted.id, updatedAt: new Date() })
            .where(eq(learningSessions.id, input.sessionId));
        }

        return mapWorkspaceRow(inserted);
      });
    },

    /**
     * 更新源码工作区的状态、本地缓存目录、错误原因、文件数或关联任务 ID。
     * @param id 工作区 UUID
     * @param patch 待更新字段子集
     * @returns
     */
    async updateWorkspace(
      id: string,
      patch: {
        rootPath?: string | null;
        status?: SourceWorkspaceStatus;
        errorMessage?: string | null;
        jobId?: string | null;
        fileCount?: number;
      },
    ): Promise<SourceWorkspace> {
      const [updated] = await db
        .update(sourceWorkspaces)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(eq(sourceWorkspaces.id, id))
        .returning();
      if (!updated) throw new WorkspaceNotFoundError(id);
      return mapWorkspaceRow(updated);
    },
  };
}

/** 源码工作区仓储实例类型 */
export type SourceRepository = ReturnType<typeof createSourceRepository>;
