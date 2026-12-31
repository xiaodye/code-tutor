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
 * 创建知识掌握度图谱应用服务，统一编排预置图谱初始化、DAG 写前环检测与手动修正持久化。
 */
export function createMemoryService(database: DatabaseClient) {
  const repository = createMemoryRepository(database);

  return {
    /**
     * 获取当前知识图谱；若首次启动数据库为空则自动写入免 Key 预置 CS 知识图谱。
     */
    async getGraph(options?: { autoSeed?: boolean }): Promise<MemoryGraphResponse> {
      if (options?.autoSeed !== false) {
        await repository.seedDemoGraphIfEmpty();
      }
      return repository.listGraph();
    },

    /**
     * 创建新的概念节点。
     */
    async createNode(input: CreateConceptNodeInput): Promise<ConceptNode> {
      return repository.createNode(input);
    },

    /**
     * 新增概念前置依赖边；若构成环路则抛出 DagCycleError。
     */
    async createEdge(input: CreateConceptEdgeInput): Promise<ConceptEdge> {
      return repository.createEdge(input.prerequisiteId, input.dependentId);
    },

    /**
     * 手动覆盖概念掌握状态或更新学习备注，并持久化至 PostgreSQL。
     */
    async updateNode(id: string, input: UpdateConceptNodeInput): Promise<ConceptNode> {
      return repository.updateNode(id, input);
    },

    /**
     * 显式幂等触发免 Key 预置图谱初始化。
     */
    async seedDemoGraph(): Promise<{ seeded: boolean; graph: MemoryGraphResponse }> {
      const seeded = await repository.seedDemoGraphIfEmpty();
      const graph = await repository.listGraph();
      return { seeded, graph };
    },
  };
}
