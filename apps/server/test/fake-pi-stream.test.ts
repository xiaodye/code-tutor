import {
  getCurrentSystemPrompt,
  normalizeContext,
  type AssistantMessage,
  type AssistantMessageEvent,
  type Model,
} from '@earendil-works/pi-ai';
import { describe, expect, it } from 'vitest';
import { createFakePiStream } from './fake-pi-stream.js';

const TEST_MODEL = {
  id: 'fake-model',
  name: 'Fake Model',
  api: 'openai-completions',
  provider: 'openai',
  baseUrl: 'http://127.0.0.1:1',
  reasoning: false,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 4096,
  maxTokens: 1024,
} satisfies Model<'openai-completions'>;

const TEST_CONTEXT = normalizeContext({
  systemPrompt: 'system',
  messages: [{ role: 'user' as const, content: 'hello', timestamp: 1 }],
});

describe('createFakePiStream native pi-ai fake', () => {
  it('emits complete native text/thinking/toolcall lifecycle with progressive partial arguments and final usage', async () => {
    const toolArguments = { title: '测试', sections: [{ sectionId: 'a' }] };
    const argumentDeltaCount = Math.ceil(JSON.stringify(toolArguments).length / 4);
    const fake = createFakePiStream([
      {
        thinking: '先思考',
        thinkingChunkSize: 1,
        text: '开始调用工具',
        deltaDelayMs: 1,
        toolCalls: [
          {
            id: 'tc-1',
            name: 'create_living_textbook',
            arguments: toolArguments,
            argumentChunkSize: 4,
          },
        ],
        usage: {
          input: 120,
          output: 30,
          cacheRead: 5,
          cacheWrite: 7,
          cost: { input: 0.1, output: 0.2, cacheRead: 0.01, cacheWrite: 0.02 },
        },
      },
    ]);

    const stream = await fake.forScene('tutor')(TEST_MODEL, TEST_CONTEXT, {});
    const events: AssistantMessageEvent[] = [];
    const snapshots: AssistantMessage[] = [];
    const thinkingLengths: number[] = [];
    const partialArgSnapshots: string[] = [];
    for await (const event of stream) {
      events.push(event);
      const partial =
        event.type === 'done'
          ? event.message
          : event.type === 'error'
            ? event.error
            : event.partial;
      snapshots.push(structuredClone(partial));
      if (event.type === 'thinking_delta') {
        const block = event.partial.content[event.contentIndex];
        thinkingLengths.push(block?.type === 'thinking' ? block.thinking.length : 0);
      }
      if (event.type === 'toolcall_delta') {
        const block = event.partial.content[event.contentIndex];
        partialArgSnapshots.push(
          block?.type === 'toolCall' ? ((block.arguments.title as string | undefined) ?? '') : '',
        );
      }
    }

    expect(events.map((event) => event.type)).toEqual([
      'start',
      'thinking_start',
      'thinking_delta',
      'thinking_delta',
      'thinking_delta',
      'thinking_end',
      'text_start',
      'text_delta',
      'text_end',
      'toolcall_start',
      ...Array.from({ length: argumentDeltaCount }, () => 'toolcall_delta' as const),
      'toolcall_end',
      'done',
    ]);
    expect(partialArgSnapshots).toContain('测试');
    expect(partialArgSnapshots.at(-1)).toBe('测试');
    expect(thinkingLengths).toEqual([1, 2, 3]);

    for (const partial of snapshots) {
      expect(partial.role).toBe('assistant');
      expect(partial.api).toBe(TEST_MODEL.api);
      expect(partial.provider).toBe(TEST_MODEL.provider);
      expect(partial.model).toBe(TEST_MODEL.id);
      expect(partial.timestamp).toBeTypeOf('number');
      expect(partial.usage).toMatchObject({
        input: expect.any(Number),
        output: expect.any(Number),
        cacheRead: expect.any(Number),
        cacheWrite: expect.any(Number),
        totalTokens: expect.any(Number),
        cost: {
          input: expect.any(Number),
          output: expect.any(Number),
          cacheRead: expect.any(Number),
          cacheWrite: expect.any(Number),
          total: expect.any(Number),
        },
      });
      expect(['stop', 'length', 'toolUse']).toContain(partial.stopReason);
    }
    expect(snapshots.at(-1)?.usage.totalTokens).toBe(162);
    expect(snapshots.at(-1)?.usage.cost.total).toBeCloseTo(0.33);

    const final = await stream.result();
    expect(final.content).toEqual([
      { type: 'thinking', thinking: '先思考' },
      { type: 'text', text: '开始调用工具' },
      {
        type: 'toolCall',
        id: 'tc-1',
        name: 'create_living_textbook',
        arguments: { title: '测试', sections: [{ sectionId: 'a' }] },
      },
    ]);
    expect(final.stopReason).toBe('toolUse');
    expect(final.usage).toMatchObject({
      input: 120,
      output: 30,
      cacheRead: 5,
      cacheWrite: 7,
      totalTokens: 162,
      cost: { input: 0.1, output: 0.2, cacheRead: 0.01, cacheWrite: 0.02 },
    });
    expect(final.usage.cost.total).toBeCloseTo(0.33);
  });

  it('ends with a native aborted error event when AbortSignal fires during delay', async () => {
    const fake = createFakePiStream([{ delayMs: 1_000, text: '不应输出' }]);
    const controller = new AbortController();
    const stream = await fake.forScene('tutor')(TEST_MODEL, TEST_CONTEXT, {
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 10);

    const events: AssistantMessageEvent[] = [];
    for await (const event of stream) events.push(event);

    expect(events.map((event) => event.type)).toEqual(['start', 'error']);
    const errorEvent = events[1];
    expect(errorEvent?.type).toBe('error');
    if (errorEvent?.type === 'error') {
      expect(errorEvent.reason).toBe('aborted');
      expect(errorEvent.error.stopReason).toBe('aborted');
      expect(errorEvent.error.errorMessage).toContain('Aborted');
    }
    const final = await stream.result();
    expect(final.stopReason).toBe('aborted');
    expect(final.content).toEqual([]);
  });

  it('encodes scripted async failures as a native error event and stopReason error', async () => {
    const fake = createFakePiStream([{ text: '部分输出', error: '上游模型不可用' }]);
    const stream = await fake.forScene('lab_generate')(TEST_MODEL, TEST_CONTEXT, {});
    const events: AssistantMessageEvent[] = [];
    for await (const event of stream) events.push(event);

    expect(events.some((event) => event.type === 'done')).toBe(false);
    const errorEvent = events.at(-1);
    expect(errorEvent?.type).toBe('error');
    if (errorEvent?.type === 'error') {
      expect(errorEvent.reason).toBe('error');
      expect(errorEvent.error.stopReason).toBe('error');
      expect(errorEvent.error.errorMessage).toBe('上游模型不可用');
      expect(errorEvent.error.content).toEqual([{ type: 'text', text: '部分输出' }]);
    }
    expect((await stream.result()).stopReason).toBe('error');
  });

  it('matches scripted scenes, falls back in order, and records scene/model/context/options', async () => {
    const fake = createFakePiStream([
      { text: 'tutor-1' },
      { scene: 'lab_generate', text: 'lab-1' },
      { scene: 'lab_generate', text: 'lab-2' },
      { thinking: '最后一个兜底' },
    ]);

    const tutorStream = await fake.forScene('tutor')(TEST_MODEL, TEST_CONTEXT, {
      apiKey: 'sk-test',
    });
    expect((await tutorStream.result()).content).toEqual([{ type: 'text', text: 'tutor-1' }]);

    const labStream = await fake.forScene('lab_generate')(TEST_MODEL, TEST_CONTEXT, {});
    expect((await labStream.result()).content).toEqual([{ type: 'text', text: 'lab-1' }]);

    const fallbackStream = await fake.forScene('lab_heal')(TEST_MODEL, TEST_CONTEXT, {});
    expect((await fallbackStream.result()).content).toEqual([
      { type: 'thinking', thinking: '最后一个兜底' },
    ]);

    const records = fake.requests;
    expect(records.map((record) => record.scene)).toEqual(['tutor', 'lab_generate', 'lab_heal']);
    expect(records.every((record) => record.model.id === TEST_MODEL.id)).toBe(true);
    expect(records[0]?.context).toEqual(TEST_CONTEXT);
    expect(getCurrentSystemPrompt(records[0]?.context.messages ?? [])).toBe('system');
    expect(records[0]?.options?.apiKey).toBe('sk-test');
  });
});
