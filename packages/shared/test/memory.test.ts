import { describe, expect, it } from 'vitest';
import {
  CreateConceptEdgeInputSchema,
  CreateConceptNodeInputSchema,
  MemoryGraphResponseSchema,
  UpdateConceptNodeInputSchema,
} from '../src/index.js';

describe('memory graph shared contracts', () => {
  it('validates concept node creation, edge creation, and manual override inputs', () => {
    const node = CreateConceptNodeInputSchema.parse({
      slug: 'edge-relaxation',
      title: '边松弛 (Relaxation)',
      category: '图论算法',
      mastery: 'red',
    });
    expect(node.notes).toBe('');

    const edge = CreateConceptEdgeInputSchema.parse({
      prerequisiteId: '11111111-1111-4111-8111-111111111111',
      dependentId: '22222222-2222-4222-8222-222222222222',
    });
    expect(edge.prerequisiteId).not.toBe(edge.dependentId);

    const patch = UpdateConceptNodeInputSchema.parse({
      mastery: 'green',
      notes: '已理解非负权边贪心最优子结构。',
    });
    expect(patch.mastery).toBe('green');
  });

  it('rejects invalid slugs or mastery colors', () => {
    expect(
      CreateConceptNodeInputSchema.safeParse({ slug: 'Invalid Slug!', title: 'Test' }).success,
    ).toBe(false);
    expect(UpdateConceptNodeInputSchema.safeParse({ mastery: 'blue' }).success).toBe(false);
    expect(MemoryGraphResponseSchema.safeParse({ nodes: [], edges: [] }).success).toBe(true);
  });
});
