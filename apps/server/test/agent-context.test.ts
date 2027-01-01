import type { LessonDocument, TurnRecord } from '@warm-tutor/shared';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { describe, expect, it } from 'vitest';
import {
  createTutorConvertToLlm,
  formatMilestonePrompt,
  hydrateHistoryToPiMessages,
} from '../src/agent/context.js';

const LESSON: LessonDocument = {
  id: '44444444-4444-4444-8444-444444444444',
  sessionId: '11111111-1111-4111-8111-111111111111',
  title: '牛顿力学三大定律',
  discipline: '物理学',
  sections: [
    {
      sectionId: 'first-law',
      title: '惯性定律',
      level: 2,
      markdown: 'FIRST_LAW_FULL_BODY_ONLY_WHEN_MENTIONED',
    },
    {
      sectionId: 'second-law',
      title: '加速度定律',
      level: 2,
      markdown: 'SECOND_LAW_FULL_BODY_F_EQ_MA',
    },
    {
      sectionId: 'third-law',
      title: '作用与反作用',
      level: 2,
      markdown: 'THIRD_LAW_FULL_BODY_ACTION_REACTION',
    },
  ],
  citations: [],
  status: 'ready',
  updatedAt: '2027-01-01T00:00:00.000Z',
};

function makeTurn(overrides: Partial<TurnRecord>): TurnRecord {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    sessionId: '11111111-1111-4111-8111-111111111111',
    role: 'user',
    content: '你好',
    thinking: '',
    status: 'completed',
    toolCalls: [],
    researchSteps: [],
    changeCards: [],
    selectionQuote: null,
    labId: null,
    milestoneKind: null,
    snapshot: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('formatMilestonePrompt', () => {
  it('formats milestone payloads with Chinese kind label and summary', () => {
    expect(formatMilestonePrompt({ kind: 'stuck', summary: '第 4 步卡住' })).toBe(
      '[交互课件里程碑 · 卡壳求助] 第 4 步卡住',
    );
    expect(formatMilestonePrompt({ kind: 'lab_complete', summary: '全部通过' })).toBe(
      '[交互课件里程碑 · 实验通关] 全部通过',
    );
  });
});

describe('hydrateHistoryToPiMessages', () => {
  it('projects user, milestone, and non-empty assistant turns while skipping empty assistant turns', () => {
    const messages = hydrateHistoryToPiMessages([
      makeTurn({ role: 'user', content: '什么是惯性？' }),
      makeTurn({ role: 'assistant', content: '' }),
      makeTurn({ role: 'assistant', content: '惯性是物体保持运动状态的性质。' }),
      makeTurn({ role: 'milestone', content: '[交互课件里程碑 · 卡壳求助] 受力分析错误' }),
    ]);

    expect(messages).toHaveLength(3);
    expect(messages[0]?.role).toBe('user');
    expect(messages[0]?.content).toBe('什么是惯性？');
    expect(messages[1]?.role).toBe('assistant');
    expect(messages[2]?.role).toBe('user');
    expect(messages[2]?.content).toContain('受力分析错误');
  });
});

describe('createTutorConvertToLlm', () => {
  it('injects snapshot, labs summary, milestone, URLs, outline, on-demand section full text, and quote without mutating original messages', () => {
    const originalUserMsg: AgentMessage = {
      role: 'user',
      content: '关于 third-law 的作用力我有点困惑',
      timestamp: 1_700_000_000_000,
    };
    const inputMessages: AgentMessage[] = [
      {
        role: 'user',
        content: '上一轮问题',
        timestamp: 1_699_999_999_000,
      },
      originalUserMsg,
    ];

    const convertToLlm = createTutorConvertToLlm({
      userContent: '关于 third-law 的作用力我有点困惑',
      latestSnapshot: { mass: 2, force: 10 },
      historyLabsSummary: ['labId=lab-1 sectionId=second-law title="受力实验" status=ready'],
      sectionId: 'second-law',
      milestone: { kind: 'checkpoint', summary: '完成斜面实验' },
      detectedUrls: ['https://example.com/newton'],
      currentLesson: LESSON,
      selectionQuote: {
        sectionId: 'second-law',
        sectionTitle: '加速度定律',
        excerpt: 'F = ma',
        intent: 'ask',
      },
    });

    const result = convertToLlm(inputMessages);
    expect(result).toHaveLength(2);
    // Earlier user message remains untouched
    expect(result[0]?.content).toBe('上一轮问题');

    // Last user message receives dynamic context block
    const injected = String(result[1]?.content);
    expect(injected).toContain('[最新交互课件画布快照 syncState] sectionId=second-law');
    expect(injected).toContain('"force":10');
    expect(injected).toContain('[当前会话已挂载实验] labId=lab-1');
    expect(injected).toContain('[里程碑唤醒事件] kind=checkpoint, sectionId=second-law');
    expect(injected).toContain('[用户贴入的参考链接] https://example.com/newton');
    expect(injected).toContain('[当前活教材大纲] 《牛顿力学三大定律》');
    // Quoted section (second-law) and explicitly mentioned section (third-law) get full text
    expect(injected).toContain('[按需注入章节全文 · second-law 加速度定律]');
    expect(injected).toContain('SECOND_LAW_FULL_BODY_F_EQ_MA');
    expect(injected).toContain('[按需注入章节全文 · third-law 作用与反作用]');
    expect(injected).toContain('THIRD_LAW_FULL_BODY_ACTION_REACTION');
    // Unquoted and unmentioned section (first-law) must NOT receive full text
    expect(injected).not.toContain('[按需注入章节全文 · first-law');
    expect(injected).toContain('[用户划词引用 · 加速度定律 (second-law) · 意图=ask] "F = ma"');
    expect(injected).toContain('关于 third-law 的作用力我有点困惑');

    // Non-persistent isolation: original message object is never mutated
    expect(originalUserMsg.content).toBe('关于 third-law 的作用力我有点困惑');
  });

  it('strips toolResult.details containing raw HTML or lesson markdown while preserving compact content', () => {
    const rawToolResult: AgentMessage = {
      role: 'toolResult',
      toolCallId: 'tc-lab-1',
      toolName: 'generate_interactive_lab',
      content: [{ type: 'text', text: JSON.stringify({ labId: 'lab-1', title: '受力实验' }) }],
      details: {
        summary: '已生成交互课件《受力实验》',
        lab: {
          id: 'lab-1',
          html: '<!DOCTYPE html><html><body>SECRET_LAB_HTML_NEVER_LEAK</body></html>',
        },
      },
      isError: false,
      timestamp: 1_700_000_001_000,
    };

    const convertToLlm = createTutorConvertToLlm({
      userContent: '继续讲解',
      latestSnapshot: null,
      historyLabsSummary: [],
      detectedUrls: [],
      currentLesson: null,
    });

    const result = convertToLlm([rawToolResult]);
    expect(result).toHaveLength(1);
    const cleaned = result[0];
    expect(cleaned?.role).toBe('toolResult');
    if (cleaned?.role === 'toolResult') {
      expect(cleaned.toolCallId).toBe('tc-lab-1');
      expect(cleaned.toolName).toBe('generate_interactive_lab');
      expect(cleaned.content).toEqual(rawToolResult.content);
      expect(cleaned.isError).toBe(false);
      expect(cleaned.details).toBeUndefined();
    }
    expect(JSON.stringify(result)).not.toContain('SECRET_LAB_HTML_NEVER_LEAK');
    // Original message retains details for in-memory AgentEvent consumers
    expect(rawToolResult.details).toBeDefined();
  });
});
