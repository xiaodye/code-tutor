import type {
  ConceptEdge,
  ConceptNode,
  CreateConceptEdgeInput,
  CreateConceptNodeInput,
  MemoryGraphResponse,
  UpdateConceptNodeInput,
} from '@warm-tutor/shared';
import type { DatabaseClient } from '../db/client.js';
import { createMemoryRepository } from '../repositories/memory.repository.js';

/**
 * 创建知识掌握度图谱应用服务，统一编排当前用户的预置图谱初始化、DAG 写前环检测与手动修正持久化。
 * @param database PostgreSQL 客户端实例
 * @returns
 */
export function createMemoryService(database: DatabaseClient) {
  const repository = createMemoryRepository(database);

  return {
    /**
     * 获取当前用户的知识图谱；若该用户图谱为空则自动写入免 Key 预置 CS 知识图谱。
     * @param userId 当前登录用户 UUID
     * @param options 可选初始化开关（`autoSeed: false` 时跳过自动 seed）
     * @returns
     */
    async getGraph(
      userId: string,
      options?: { autoSeed?: boolean },
    ): Promise<MemoryGraphResponse> {
      if (options?.autoSeed !== false) {
        await repository.seedDemoGraphIfEmpty(userId);
      }
      return repository.listGraph(userId);
    },

    /**
     * 在当前用户名下创建新的概念节点。
     * @param userId 当前登录用户 UUID
     * @param input 概念节点创建入参
     * @returns
     */
    async createNode(userId: string, input: CreateConceptNodeInput): Promise<ConceptNode> {
      return repository.createNode(userId, input);
    },

    /**
     * 在当前用户图谱内新增概念前置依赖边；若构成环路则抛出 DagCycleError。
     * @param userId 当前登录用户 UUID
     * @param input 依赖边两端的概念节点 UUID
     * @returns
     */
    async createEdge(userId: string, input: CreateConceptEdgeInput): Promise<ConceptEdge> {
      return repository.createEdge(userId, input.prerequisiteId, input.dependentId);
    },

    /**
     * 手动覆盖当前用户概念节点的掌握状态或更新学习备注，并持久化至 PostgreSQL。
     * @param userId 当前登录用户 UUID
     * @param id 概念节点 UUID
     * @param input 手动修正字段
     * @returns
     */
    async updateNode(
      userId: string,
      id: string,
      input: UpdateConceptNodeInput,
    ): Promise<ConceptNode> {
      return repository.updateNode(userId, id, input);
    },

    /**
     * 显式幂等触发当前用户的免 Key 预置图谱初始化。
     * @param userId 当前登录用户 UUID
     * @returns
     */
    async seedDemoGraph(
      userId: string,
    ): Promise<{ seeded: boolean; graph: MemoryGraphResponse }> {
      const seeded = await repository.seedDemoGraphIfEmpty(userId);
      const graph = await repository.listGraph(userId);
      return { seeded, graph };
    },
  };
}
