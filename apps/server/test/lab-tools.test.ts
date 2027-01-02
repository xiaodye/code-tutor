import type { InteractiveLab, LessonDocument, ModelConfig } from '@warm-tutor/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  createTutorTools,
  type TutorToolContext,
  type TutorToolDetails,
} from '../src/agent/index.js';
import type { LessonRepository } from '../src/repositories/lesson.repository.js';
import type { LabService } from '../src/services/lab.service.js';

const MODEL_CONFIG: ModelConfig = {
  provider: 'openai',
  model: 'gpt-4.1',
  apiKey: 'sk-unit-test',
};

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const TURN_ID = '22222222-2222-4222-8222-222222222222';
const LAB_ID = '33333333-3333-4333-8333-333333333333';
const HTML_SENTINEL = 'SUPER_SECRET_RAW_HTML_MUST_NOT_LEAK';

const VALID_HTML = `<!DOCTYPE html><html><body><div id="app">${HTML_SENTINEL}</div><script>const n = 1 + 1;</script></body></html>`;
const BROKEN_HTML = `<!DOCTYPE html><html><body><div>Broken</div><script>function broken( { return 42; }</script></body></html>`;

function makeFakeLab(overrides: Partial<InteractiveLab> = {}): InteractiveLab {
  return {
    id: LAB_ID,
    sessionId: SESSION_ID,
    turnId: TURN_ID,
    title: '二分查找实验',
    sectionId: 'invariant',
    objective: '理解区间收敛',
    prompt: 'build binary search stepper',
    html: VALID_HTML,
    snapshot: null,
    repairCount: 0,
    maxRepairs: 2,
    status: 'ready',
    lastError: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeFakeLesson(overrides: Partial<LessonDocument> = {}): LessonDocument {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    sessionId: SESSION_ID,
    title: '二分查找与循环不变量',
    sections: [
      {
        sectionId: 'invariant',
        title: '循环不变量',
        level: 2,
        markdown: '正文',
      },
    ],
    citations: [],
    status: 'ready',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeLessonRepo(lesson: LessonDocument | null = makeFakeLesson()) {
  return {
    getBySessionId: vi.fn(async () => lesson),
  } as unknown as LessonRepository;
}

function makeContext(overrides: Partial<TutorToolContext> = {}) {
  const labService = {
    createLab: vi.fn(async (input: { sectionId?: string; title: string }) =>
      makeFakeLab({ title: input.title, sectionId: input.sectionId ?? 'lab' }),
    ),
    findLabInSession: vi.fn(async (labId: string, sessionId: string) =>
      labId === LAB_ID && sessionId === SESSION_ID ? makeFakeLab() : null,
    ),
    updateLabHtml: vi.fn(async (input: { labId: string; html: string }) =>
      input.labId === LAB_ID ? makeFakeLab({ html: input.html }) : null,
    ),
  } as unknown as LabService;

  const ctx: TutorToolContext = {
    sessionId: SESSION_ID,
    turnId: TURN_ID,
    modelConfig: MODEL_CONFIG,
    labService,
    lessonRepo: makeLessonRepo(),
    ...overrides,
  };
  return { ctx, labService };
}

describe('create_interactive_lab: direct main-agent creation', () => {
  it('validates a full HTML candidate, saves it directly, and returns compact metadata only', async () => {
    const { ctx, labService } = makeContext();
    const tool = createTutorTools(ctx).find((t) => t.name === 'create_interactive_lab')!;

    const result = await tool.execute('tc-create', {
      title: '边界可视化',
      objective: '观察 mid 指针',
      prompt: 'pointer viz',
      sectionId: 'invariant',
      html: VALID_HTML,
    });

    expect(result.isError).toBeFalsy();
    expect(labService.createLab).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      turnId: TURN_ID,
      sectionId: 'invariant',
      title: '边界可视化',
      objective: '观察 mid 指针',
      prompt: 'pointer viz',
      html: VALID_HTML,
    });
    expect(JSON.stringify(result.content)).not.toContain(HTML_SENTINEL);
    expect(JSON.stringify(result.content)).toContain(LAB_ID);
    const details = result.details as TutorToolDetails;
    expect(details.lab?.id).toBe(LAB_ID);
    expect(details.summary).toContain('边界可视化');
  });

  it('creates an independent lab without a section anchor', async () => {
    const { ctx, labService } = makeContext();
    const tool = createTutorTools(ctx).find((t) => t.name === 'create_interactive_lab')!;

    const result = await tool.execute('tc-independent', {
      title: '独立实验',
      objective: '自由探索',
      html: VALID_HTML,
    });

    expect(result.isError).toBeFalsy();
    const call = (labService.createLab as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
      sectionId?: string;
    };
    expect(call.sectionId).toBeUndefined();
  });

  it('returns validation diagnostics as a tool error without persisting an invalid candidate', async () => {
    const { ctx, labService } = makeContext();
    const tool = createTutorTools(ctx).find((t) => t.name === 'create_interactive_lab')!;

    const result = await tool.execute('tc-invalid', {
      title: '非法候选',
      objective: '验证诊断反馈',
      sectionId: 'invariant',
      html: BROKEN_HTML,
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('JavaScript 语法错误');
    expect(labService.createLab).not.toHaveBeenCalled();
  });

  it('rejects a section anchor that is not in the current session saved lesson', async () => {
    const { ctx, labService } = makeContext({ lessonRepo: makeLessonRepo(null) });
    const tool = createTutorTools(ctx).find((t) => t.name === 'create_interactive_lab')!;

    const result = await tool.execute('tc-bad-anchor', {
      title: '无效锚点',
      objective: '验证章节归属',
      sectionId: 'other-session-section',
      html: VALID_HTML,
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('other-session-section');
    expect(labService.createLab).not.toHaveBeenCalled();
  });

  it('does not persist when the turn is aborted during anchor lookup', async () => {
    const controller = new AbortController();
    const lessonRepo = {
      getBySessionId: vi.fn(async () => {
        controller.abort();
        return makeFakeLesson();
      }),
    } as unknown as LessonRepository;
    const { ctx, labService } = makeContext({ lessonRepo });
    const tool = createTutorTools(ctx).find((t) => t.name === 'create_interactive_lab')!;

    await expect(
      tool.execute(
        'tc-abort-during-anchor',
        {
          title: '中止竞态',
          objective: '中止后不落库',
          sectionId: 'invariant',
          html: VALID_HTML,
        },
        controller.signal,
      ),
    ).rejects.toThrow('Aborted');
    expect(labService.createLab).not.toHaveBeenCalled();
  });

  it('rejects an anchor when no lesson repository is available', async () => {
    const { ctx, labService } = makeContext({ lessonRepo: undefined });
    const tool = createTutorTools(ctx).find((t) => t.name === 'create_interactive_lab')!;

    const result = await tool.execute('tc-no-lesson', {
      title: '无教材锚点',
      objective: '验证锚点失败',
      sectionId: 'invariant',
      html: VALID_HTML,
    });

    expect(result.isError).toBe(true);
    expect(labService.createLab).not.toHaveBeenCalled();
  });
});

describe('read_interactive_lab: session-scoped source lookup', () => {
  it('returns the current saved HTML and metadata for a lab in the current session', async () => {
    const { ctx } = makeContext();
    const tool = createTutorTools(ctx).find((t) => t.name === 'read_interactive_lab')!;

    const result = await tool.execute('tc-read', { labId: LAB_ID });

    expect(result.isError).toBeFalsy();
    const payload = JSON.parse((result.content[0] as { text: string }).text) as {
      labId: string;
      html: string;
      sectionId: string;
      objective: string;
      prompt: string;
    };
    expect(payload.labId).toBe(LAB_ID);
    expect(payload.html).toContain(HTML_SENTINEL);
    expect(payload.sectionId).toBe('invariant');
    expect(payload.objective).toBe('理解区间收敛');
    expect(payload.prompt).toBe('build binary search stepper');
    expect((result.details as TutorToolDetails).lab).toBeUndefined();
  });

  it('reports not_found without returning source for labs outside the current session', async () => {
    const { ctx, labService } = makeContext();
    (labService.findLabInSession as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const tool = createTutorTools(ctx).find((t) => t.name === 'read_interactive_lab')!;

    const result = await tool.execute('tc-read-other', { labId: LAB_ID });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('当前会话中不存在课件');
  });
});

describe('update_interactive_lab: validated in-place replacement', () => {
  it('validates full HTML, updates the target lab in the current session, and returns compact metadata', async () => {
    const { ctx, labService } = makeContext();
    const tool = createTutorTools(ctx).find((t) => t.name === 'update_interactive_lab')!;

    const result = await tool.execute('tc-update', {
      labId: LAB_ID,
      html: VALID_HTML,
      summary: '新增对比开关',
    });

    expect(result.isError).toBeFalsy();
    expect(labService.updateLabHtml).toHaveBeenCalledWith({
      labId: LAB_ID,
      sessionId: SESSION_ID,
      html: VALID_HTML,
      summary: '新增对比开关',
    });
    expect(JSON.stringify(result.content)).not.toContain(HTML_SENTINEL);
    expect(JSON.stringify(result.content)).toContain(LAB_ID);
    const details = result.details as TutorToolDetails;
    expect(details.labUpdated?.lab.id).toBe(LAB_ID);
    expect(details.changeCard?.changeKind).toBe('updated');
  });

  it('returns diagnostics as a tool error and does not update on invalid HTML', async () => {
    const { ctx, labService } = makeContext();
    const tool = createTutorTools(ctx).find((t) => t.name === 'update_interactive_lab')!;

    const result = await tool.execute('tc-update-invalid', {
      labId: LAB_ID,
      html: BROKEN_HTML,
      summary: '非法修订',
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('JavaScript 语法错误');
    expect(labService.updateLabHtml).not.toHaveBeenCalled();
  });

  it('rejects updating a lab that is not in the current session without exposing data', async () => {
    const { ctx, labService } = makeContext();
    (labService.updateLabHtml as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const tool = createTutorTools(ctx).find((t) => t.name === 'update_interactive_lab')!;

    const result = await tool.execute('tc-update-other', {
      labId: LAB_ID,
      html: VALID_HTML,
      summary: '跨会话修订',
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('当前会话中不存在课件');
  });
});
