import type {
  InteractiveLab,
  LessonDocument,
  ModelConfig,
  TutorSsePayload,
} from '@warm-tutor/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  createTutorTools,
  runTutorAgent,
  type TutorToolContext,
  type TutorToolDetails,
} from '../src/agent/index.js';
import type { LessonRepository } from '../src/repositories/lesson.repository.js';
import type { LabService } from '../src/services/lab.service.js';
import type { ResearchService } from '../src/services/research.service.js';
import { createFakePiStream } from './fake-pi-stream.js';

const MODEL_CONFIG: ModelConfig = {
  provider: 'openai',
  model: 'gpt-4.1',
  apiKey: 'sk-unit-test',
};

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const TURN_ID = '22222222-2222-4222-8222-222222222222';
const LAB_ID = '33333333-3333-4333-8333-333333333333';
const HTML_SENTINEL = 'SUPER_SECRET_RAW_HTML_MUST_NOT_LEAK';

const VALID_LAB_HTML = `<!DOCTYPE html><html><body><div>${HTML_SENTINEL}</div><script>const ok = 1 + 1;</script></body></html>`;

function makeFakeLab(overrides: Partial<InteractiveLab> = {}): InteractiveLab {
  return {
    id: LAB_ID,
    sessionId: SESSION_ID,
    turnId: TURN_ID,
    title: '二分查找实验',
    sectionId: 'binary-search',
    objective: '理解区间收敛',
    prompt: 'build binary search stepper',
    html: VALID_LAB_HTML,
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
    subtitle: '从边界错误到严格证明',
    discipline: '算法与数据结构',
    sections: [
      {
        sectionId: 'invariant',
        title: '循环不变量',
        level: 2,
        markdown: 'LONG_TEXTBOOK_BODY_SHOULD_NOT_ECHO_BACK_TO_MAIN_HISTORY',
      },
    ],
    citations: [],
    status: 'ready',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function createStubContext(overrides: Partial<TutorToolContext> = {}): TutorToolContext {
  const labService = {
    createLab: vi.fn(async (input: { sectionId?: string; title: string }) =>
      makeFakeLab({ sectionId: input.sectionId ?? 'lab', title: input.title }),
    ),
    findLabInSession: vi.fn(async () => makeFakeLab()),
    updateLabHtml: vi.fn(async (input: { html: string }) =>
      makeFakeLab({ title: '迭代后的实验', html: input.html }),
    ),
  } as unknown as LabService;

  return {
    sessionId: SESSION_ID,
    turnId: TURN_ID,
    modelConfig: MODEL_CONFIG,
    labService,
    ...overrides,
  };
}

describe('createTutorTools assembly & native Pi 1.x metadata', () => {
  const lessonRepo = {
    saveLesson: vi.fn(async () => makeFakeLesson()),
    patchLesson: vi.fn(async () => ({
      lesson: makeFakeLesson(),
      affectedSectionIds: ['invariant'],
      changeKind: 'updated' as const,
    })),
    getBySessionId: vi.fn(async () => makeFakeLesson()),
  } as unknown as LessonRepository;

  const researchService = {
    webSearch: vi.fn(async (query: string) => ({
      ok: true,
      query,
      results: [
        {
          title: 'Binary Search Invariant',
          url: 'https://example.com/bs',
          domain: 'example.com',
          snippet: 'Loop invariant proof.',
        },
      ],
    })),
    fetchWebpage: vi.fn(async (url: string) => ({
      ok: false,
      url,
      domain: 'example.com',
      title: '',
      content: '',
      truncated: false,
      error: 'HTTP 500',
    })),
  } as unknown as ResearchService;

  it('mounts tools conditionally based on optional lessonRepo and researchService dependencies', () => {
    const minimal = createTutorTools(createStubContext());
    expect(minimal.map((t) => t.name)).toEqual([
      'create_interactive_lab',
      'read_interactive_lab',
      'update_interactive_lab',
    ]);

    const withLesson = createTutorTools(createStubContext({ lessonRepo }));
    expect(withLesson.map((t) => t.name)).toEqual([
      'create_interactive_lab',
      'read_interactive_lab',
      'update_interactive_lab',
      'create_living_textbook',
      'patch_living_textbook',
    ]);

    const withResearch = createTutorTools(createStubContext({ researchService }));
    expect(withResearch.map((t) => t.name)).toEqual([
      'create_interactive_lab',
      'read_interactive_lab',
      'update_interactive_lab',
      'web_search',
      'fetch_webpage',
    ]);

    const full = createTutorTools(createStubContext({ lessonRepo, researchService }));
    expect(full.map((t) => t.name)).toEqual([
      'create_interactive_lab',
      'read_interactive_lab',
      'update_interactive_lab',
      'create_living_textbook',
      'patch_living_textbook',
      'web_search',
      'fetch_webpage',
    ]);
  });

  it('declares native Pi executionMode, replay policy, and non-empty UI label on every tool', () => {
    const tools = createTutorTools(createStubContext({ lessonRepo, researchService }));
    const byName = new Map(tools.map((t) => [t.name, t]));

    for (const readOnlyName of ['read_interactive_lab', 'web_search', 'fetch_webpage']) {
      const tool = byName.get(readOnlyName)!;
      expect(tool.executionMode).toBe('parallel');
      expect(tool.replay).toBe('safe');
      expect(tool.label.trim().length).toBeGreaterThan(0);
    }

    for (const writeName of [
      'create_interactive_lab',
      'update_interactive_lab',
      'create_living_textbook',
      'patch_living_textbook',
    ]) {
      const tool = byName.get(writeName)!;
      expect(tool.executionMode).toBe('sequential');
      expect(tool.replay).toBe('never');
      expect(tool.label.trim().length).toBeGreaterThan(0);
    }
  });

  it('streams research running progress via onUpdate and returns final step + summary in details', async () => {
    const tools = createTutorTools(createStubContext({ researchService }));
    const webSearch = tools.find((t) => t.name === 'web_search')!;
    const fetchWebpage = tools.find((t) => t.name === 'fetch_webpage')!;

    const searchUpdates: TutorToolDetails[] = [];
    const searchResult = await webSearch.execute(
      'tc-search',
      { query: 'binary search' },
      undefined,
      (partial) => searchUpdates.push(partial.details as TutorToolDetails),
    );
    expect(searchUpdates).toHaveLength(1);
    expect(searchUpdates[0]?.researchStep).toMatchObject({
      stepId: 'tc-search',
      kind: 'search',
      status: 'running',
    });
    const searchDetails = searchResult.details as TutorToolDetails;
    expect(searchDetails.researchStep).toMatchObject({
      stepId: 'tc-search',
      status: 'done',
      resultCount: 1,
    });
    expect(searchDetails.summary).toContain('binary search');

    const fetchUpdates: TutorToolDetails[] = [];
    const fetchResult = await fetchWebpage.execute(
      'tc-fetch',
      { url: 'https://example.com/broken' },
      undefined,
      (partial) => fetchUpdates.push(partial.details as TutorToolDetails),
    );
    expect(fetchUpdates).toHaveLength(1);
    expect(fetchUpdates[0]?.researchStep?.status).toBe('running');
    const fetchDetails = fetchResult.details as TutorToolDetails;
    expect(fetchDetails.researchStep?.status).toBe('skipped');
    expect(fetchDetails.summary).toContain('example.com');
  });

  it('keeps raw HTML out of model content and returns structured details for lab & textbook tools', async () => {
    const ctx = createStubContext({ lessonRepo });
    const tools = createTutorTools(ctx);
    const byName = new Map(tools.map((t) => [t.name, t]));

    const createLabRes = await byName.get('create_interactive_lab')!.execute('tc-new-lab', {
      sectionId: 'invariant',
      title: '边界可视化',
      objective: '观察 mid 指针',
      prompt: 'pointer viz',
      html: VALID_LAB_HTML,
    });
    expect(JSON.stringify(createLabRes.content)).not.toContain(HTML_SENTINEL);
    expect((createLabRes.details as TutorToolDetails).lab?.status).toBe('ready');
    expect((createLabRes.details as TutorToolDetails).summary).toContain('边界可视化');

    const updateLabRes = await byName.get('update_interactive_lab')!.execute('tc-upd-lab', {
      labId: LAB_ID,
      html: VALID_LAB_HTML,
      summary: '新增步数统计',
    });
    expect(ctx.labService.updateLabHtml).toHaveBeenCalledWith(
      expect.objectContaining({ labId: LAB_ID, summary: '新增步数统计' }),
    );
    expect(JSON.stringify(updateLabRes.content)).not.toContain(HTML_SENTINEL);
    expect((updateLabRes.details as TutorToolDetails).changeCard?.summary).toBe('新增步数统计');

    const lessonRes = await byName.get('create_living_textbook')!.execute('tc-lesson', {
      title: '二分查找与循环不变量',
      sections: [
        {
          sectionId: 'invariant',
          title: '循环不变量',
          markdown: 'LONG_TEXTBOOK_BODY_SHOULD_NOT_ECHO_BACK_TO_MAIN_HISTORY',
        },
      ],
    });
    expect(JSON.stringify(lessonRes.content)).not.toContain('LONG_TEXTBOOK_BODY');
    const lessonDetails = lessonRes.details as TutorToolDetails;
    expect(lessonDetails.lessonUpdate?.lesson.title).toBe('二分查找与循环不变量');
    expect(lessonDetails.lessonStreamFinal?.sections).toHaveLength(1);
    expect(lessonDetails.changeCard?.targetType).toBe('lesson');
    expect(lessonDetails.summary).toContain('二分查找与循环不变量');
  });

  it('normalizes citations consistently in create_living_textbook and patch_living_textbook', async () => {
    const localLessonRepo = {
      saveLesson: vi.fn(async () => makeFakeLesson()),
      patchLesson: vi.fn(async () => ({
        lesson: makeFakeLesson(),
        affectedSectionIds: ['invariant'],
        changeKind: 'updated' as const,
      })),
    } as unknown as LessonRepository;
    const tools = createTutorTools(createStubContext({ lessonRepo: localLessonRepo }));
    const byName = new Map(tools.map((t) => [t.name, t]));

    const rawCitations = [
      {
        index: 0.2,
        title: 'Ref A',
        url: 'https://example.com/a',
        domain: 'example.com',
        snippet: '',
      },
      {
        index: 2.6,
        title: 'Ref B',
        url: 'https://example.com/b',
        domain: 'example.com',
        snippet: 'Key quote',
      },
    ];
    const expected = [
      { index: 1, title: 'Ref A', url: 'https://example.com/a', domain: 'example.com' },
      {
        index: 3,
        title: 'Ref B',
        url: 'https://example.com/b',
        domain: 'example.com',
        snippet: 'Key quote',
      },
    ];

    await byName.get('create_living_textbook')!.execute('tc-cit-create', {
      title: '引用测试',
      sections: [{ sectionId: 's1', title: 'S1', markdown: 'body' }],
      citations: rawCitations,
    });
    expect(localLessonRepo.saveLesson).toHaveBeenCalledWith(
      expect.objectContaining({ citations: expected }),
    );

    await byName.get('patch_living_textbook')!.execute('tc-cit-patch', {
      operation: 'update_section',
      sectionId: 'invariant',
      markdown: 'updated',
      summary: '补充引用',
      citations: rawCitations,
    });
    expect(localLessonRepo.patchLesson).toHaveBeenCalledWith(
      expect.objectContaining({ citations: expected }),
    );
  });
});

describe('runTutorAgent main loop with direct lab creation', () => {
  it('aborts an in-flight turn without emitting lab_placeholder events and preserves abort semantics', async () => {
    const controller = new AbortController();
    const labService = {
      createLab: vi.fn(async () => makeFakeLab()),
    } as unknown as LabService;

    const fakeStream = createFakePiStream([
      {
        scene: 'tutor',
        delayMs: 200,
        text: '不应该继续生成',
      },
    ]);

    const events: TutorSsePayload[] = [];
    for await (const event of runTutorAgent({
      sessionId: SESSION_ID,
      turnId: TURN_ID,
      userTurnId: '55555555-5555-4555-8555-555555555555',
      historyTurns: [],
      historyLabsSummary: [],
      userContent: '不用了',
      modelConfig: MODEL_CONFIG,
      latestSnapshot: null,
      effectiveLabId: null,
      detectedUrls: [],
      streamFnFactory: fakeStream.forScene,
      labService,
      signal: controller.signal,
    })) {
      events.push(event);
      if (event.type === 'turn_started') {
        controller.abort();
      }
    }

    expect(events.some((e) => e.type === 'turn_aborted')).toBe(true);
    expect(labService.createLab).not.toHaveBeenCalled();
  });
});
