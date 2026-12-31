import type { LessonSection, LessonStreamDelta } from '@warm-tutor/shared';

interface EmittedSectionState {
  sectionId: string;
  title: string;
  markdownLength: number;
}

/** 活教材工具入参最终态结构（用于补齐流式阶段尚未推送的尾部增量） */
export interface FinalLessonStreamPayload {
  /** 活教材主标题 */
  title: string;
  /** 可选副标题 */
  subtitle?: string;
  /** 可选学科分类 */
  discipline?: string;
  /** 完整有序章节列表 */
  sections: LessonSection[];
}

/**
 * 创建活教材工具入参增量流追踪器：
 * 在 `pi-ai` `toolcall_delta` 流式解析阶段实时提取 `title` 与各章节 `markdown` 增量并去重，
 * 避免工具参数生成完毕后才一次性推送，同时保证 `flushFinal` 仅补发未推送的尾部片段且不重复字符。
 * @returns 具备增量解析（`pushPartialArgs`）与终态补齐（`flushFinal`）方法的追踪器实例
 */
export function createLessonStreamTracker() {
  let emittedTitle = '';
  let emittedSubtitle = '';
  let emittedDiscipline = '';
  const emittedSections = new Map<number, EmittedSectionState>();

  return {
    /**
     * 消费一次 `toolcall_delta` 解析出的部分工具参数对象，产出本帧应立刻推送的新增 `LessonStreamDelta` 列表。
     * @param partialArgs `pi-ai` `parseStreamingJson` 产出的部分工具入参对象
     * @returns
     */
    pushPartialArgs(partialArgs: Record<string, unknown>): LessonStreamDelta[] {
      const deltas: LessonStreamDelta[] = [];

      const rawTitle = typeof partialArgs.title === 'string' ? partialArgs.title.trim() : '';
      const rawSubtitle =
        typeof partialArgs.subtitle === 'string' ? partialArgs.subtitle.trim() : '';
      const rawDiscipline =
        typeof partialArgs.discipline === 'string' ? partialArgs.discipline.trim() : '';

      // 仅当标题稳定（出现后续字段或标题非空且变化）时推送文档级元数据
      const hasFollowupKey =
        'subtitle' in partialArgs || 'discipline' in partialArgs || 'sections' in partialArgs;
      if (
        rawTitle &&
        (hasFollowupKey || rawTitle.length >= 2) &&
        (rawTitle !== emittedTitle ||
          (rawSubtitle && rawSubtitle !== emittedSubtitle) ||
          (rawDiscipline && rawDiscipline !== emittedDiscipline))
      ) {
        emittedTitle = rawTitle;
        if (rawSubtitle) emittedSubtitle = rawSubtitle;
        if (rawDiscipline) emittedDiscipline = rawDiscipline;
        deltas.push({
          title: emittedTitle,
          ...(emittedSubtitle ? { subtitle: emittedSubtitle } : {}),
          ...(emittedDiscipline ? { discipline: emittedDiscipline } : {}),
          status: 'streaming',
        });
      }

      const rawSections = Array.isArray(partialArgs.sections) ? partialArgs.sections : [];
      for (let i = 0; i < rawSections.length; i += 1) {
        const entry = rawSections[i];
        if (!entry || typeof entry !== 'object') continue;
        const sec = entry as Record<string, unknown>;

        const rawSectionId = typeof sec.sectionId === 'string' ? sec.sectionId.trim() : '';
        // 等到同章节出现 title / level / markdown 或已有下一章节时，再确认 sectionId 已完整闭合
        const sectionIdReady =
          Boolean(rawSectionId) &&
          ('title' in sec || 'level' in sec || 'markdown' in sec || i < rawSections.length - 1);
        if (!sectionIdReady) continue;

        const rawSecTitle = typeof sec.title === 'string' ? sec.title : '';
        const rawMarkdown = typeof sec.markdown === 'string' ? sec.markdown : '';
        const prev = emittedSections.get(i);

        if (!prev) {
          // 首次推送该章节：若已有 markdown 内容或标题已闭合（出现 markdown 字段）即推送
          const titleReady = Boolean(rawSecTitle) && ('markdown' in sec || 'level' in sec);
          if (rawMarkdown.length > 0 || titleReady) {
            emittedSections.set(i, {
              sectionId: rawSectionId,
              title: rawSecTitle || rawSectionId,
              markdownLength: rawMarkdown.length,
            });
            deltas.push({
              sectionIndex: i,
              sectionId: rawSectionId,
              sectionTitle: rawSecTitle || rawSectionId,
              markdownDelta: rawMarkdown,
              status: 'streaming',
            });
          }
          continue;
        }

        const nextTitle = rawSecTitle || prev.title;
        if (rawMarkdown.length > prev.markdownLength) {
          const markdownDelta = rawMarkdown.slice(prev.markdownLength);
          prev.title = nextTitle;
          prev.markdownLength = rawMarkdown.length;
          deltas.push({
            sectionIndex: i,
            sectionId: prev.sectionId,
            sectionTitle: nextTitle,
            markdownDelta,
            status: 'streaming',
          });
        } else if (nextTitle !== prev.title && 'markdown' in sec) {
          prev.title = nextTitle;
          deltas.push({
            sectionIndex: i,
            sectionId: prev.sectionId,
            sectionTitle: nextTitle,
            markdownDelta: '',
            status: 'streaming',
          });
        }
      }

      return deltas;
    },

    /**
     * 在 `create_living_textbook.execute` 执行时补齐尚未通过 `toolcall_delta` 推送的剩余元数据与正文尾段。
     * @param finalPayload 工具执行时收到的完整校验参数
     * @returns
     */
    flushFinal(finalPayload: FinalLessonStreamPayload): LessonStreamDelta[] {
      const deltas: LessonStreamDelta[] = [];

      if (
        finalPayload.title !== emittedTitle ||
        (finalPayload.subtitle ?? '') !== emittedSubtitle ||
        (finalPayload.discipline ?? '') !== emittedDiscipline
      ) {
        emittedTitle = finalPayload.title;
        emittedSubtitle = finalPayload.subtitle ?? '';
        emittedDiscipline = finalPayload.discipline ?? '';
        deltas.push({
          title: finalPayload.title,
          ...(finalPayload.subtitle ? { subtitle: finalPayload.subtitle } : {}),
          ...(finalPayload.discipline ? { discipline: finalPayload.discipline } : {}),
          status: 'streaming',
        });
      }

      for (let i = 0; i < finalPayload.sections.length; i += 1) {
        const sec = finalPayload.sections[i];
        if (!sec) continue;
        const prev = emittedSections.get(i);
        if (!prev) {
          emittedSections.set(i, {
            sectionId: sec.sectionId,
            title: sec.title,
            markdownLength: sec.markdown.length,
          });
          deltas.push({
            sectionIndex: i,
            sectionId: sec.sectionId,
            sectionTitle: sec.title,
            markdownDelta: sec.markdown,
            status: 'streaming',
          });
        } else if (sec.markdown.length > prev.markdownLength) {
          const tail = sec.markdown.slice(prev.markdownLength);
          prev.markdownLength = sec.markdown.length;
          prev.title = sec.title;
          deltas.push({
            sectionIndex: i,
            sectionId: sec.sectionId,
            sectionTitle: sec.title,
            markdownDelta: tail,
            status: 'streaming',
          });
        }
      }

      return deltas;
    },
  };
}

/** 活教材增量流追踪器实例类型 */
export type LessonStreamTracker = ReturnType<typeof createLessonStreamTracker>;
