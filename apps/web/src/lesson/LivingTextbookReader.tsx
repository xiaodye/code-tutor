import type {
  LessonAnchoredLab,
  LessonChangeKind,
  LessonDocument,
  LessonSelectionQuote,
  ThemeMode,
} from '@code-tutor/shared';
import { Button } from '@heroui/react';
import {
  BookOpen,
  Check,
  ExternalLink,
  ListTree,
  MessageSquarePlus,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LabAnchorCard } from './LabAnchorCard';
import { MarkdownContent } from './MarkdownContent';

interface RecentChangeMeta {
  sectionIds: string[];
  changeKind: LessonChangeKind;
  summary: string;
}

interface LivingTextbookReaderProps {
  lesson: LessonDocument;
  labs: LessonAnchoredLab[];
  activeLabId: string | null;
  theme: ThemeMode;
  isCompact: boolean;
  tocOpen: boolean;
  onCloseToc: () => void;
  scrollToSectionId: string | null;
  onSectionScrolled?: () => void;
  onOpenLab: (labId: string) => void;
  onSplitLab: (labId: string) => void;
  recentChange?: RecentChangeMeta | null;
  onDismissRecentChange?: () => void;
  onQuoteSelection?: (quote: LessonSelectionQuote) => void;
}

const CHANGE_BADGE_LABELS: Record<LessonChangeKind, string> = {
  created: '新生成',
  updated: '已修订',
  appended: '新补充',
  inserted: '新章节',
  removed: '已精简',
  undone: '已撤销',
};

export function LivingTextbookReader({
  lesson,
  labs,
  activeLabId,
  theme,
  isCompact,
  tocOpen,
  onCloseToc,
  scrollToSectionId,
  onSectionScrolled,
  onOpenLab,
  onSplitLab,
  recentChange,
  onDismissRecentChange,
  onQuoteSelection,
}: LivingTextbookReaderProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [highlightedSectionId, setHighlightedSectionId] = useState<string | null>(null);
  const [highlightedCitationIndex, setHighlightedCitationIndex] = useState<number | null>(null);
  const [selectionPopup, setSelectionPopup] = useState<{
    sectionId: string;
    sectionTitle: string;
    excerpt: string;
    top: number;
    left: number;
  } | null>(null);

  const scrollToElementById = useCallback((elementId: string) => {
    const container = scrollContainerRef.current;
    const target = container
      ? container.querySelector<HTMLElement>(`#${CSS.escape(elementId)}`)
      : document.getElementById(elementId);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  useEffect(() => {
    if (!scrollToSectionId) return;
    const timer = window.setTimeout(() => {
      scrollToElementById(`lesson-section-${scrollToSectionId}`);
      setHighlightedSectionId(scrollToSectionId);
      onSectionScrolled?.();
    }, 30);
    const clearTimer = window.setTimeout(() => {
      setHighlightedSectionId((prev) => (prev === scrollToSectionId ? null : prev));
    }, 2400);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(clearTimer);
    };
  }, [onSectionScrolled, scrollToElementById, scrollToSectionId]);

  const handleCitationClick = useCallback(
    (index: number) => {
      scrollToElementById(`lesson-citation-${index}`);
      setHighlightedCitationIndex(index);
      window.setTimeout(() => {
        setHighlightedCitationIndex((prev) => (prev === index ? null : prev));
      }, 2200);
    },
    [scrollToElementById],
  );

  const handleTocJump = (sectionId: string) => {
    scrollToElementById(`lesson-section-${sectionId}`);
    setHighlightedSectionId(sectionId);
    window.setTimeout(() => {
      setHighlightedSectionId((prev) => (prev === sectionId ? null : prev));
    }, 1800);
    onCloseToc();
  };

  // 客户端监听活教材正文真实文本选区（Selection），在选区上方浮现轻量「问私教 / 补充举例」操作条
  const handleMouseUp = useCallback(() => {
    if (!onQuoteSelection) return;
    const sel = window.getSelection();
    const rawText = sel?.toString().trim() ?? '';
    if (!sel || sel.rangeCount === 0 || rawText.length < 2) {
      setSelectionPopup(null);
      return;
    }

    const container = scrollContainerRef.current;
    const anchorNode = sel.anchorNode;
    if (!container || !anchorNode || !container.contains(anchorNode)) {
      setSelectionPopup(null);
      return;
    }

    const anchorEl =
      anchorNode.nodeType === Node.ELEMENT_NODE
        ? (anchorNode as HTMLElement)
        : anchorNode.parentElement;
    const sectionEl = anchorEl?.closest<HTMLElement>('[data-section-id]');
    if (!sectionEl) {
      setSelectionPopup(null);
      return;
    }

    const sectionId = sectionEl.dataset.sectionId ?? '';
    const sectionTitle = sectionEl.dataset.sectionTitle ?? sectionId;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    const hostRect = container.getBoundingClientRect();

    setSelectionPopup({
      sectionId,
      sectionTitle,
      excerpt: rawText.slice(0, 500),
      top: Math.max(12, rect.top - hostRect.top - 42),
      left: Math.max(16, Math.min(rect.left - hostRect.left, hostRect.width - 210)),
    });
  }, [onQuoteSelection]);

  const emitSelectionAction = (intent: 'ask' | 'example') => {
    if (!selectionPopup || !onQuoteSelection) return;
    onQuoteSelection({
      sectionId: selectionPopup.sectionId,
      sectionTitle: selectionPopup.sectionTitle,
      excerpt: selectionPopup.excerpt,
      intent,
    });
    setSelectionPopup(null);
    window.getSelection()?.removeAllRanges();
  };

  // 将未匹配到显式章节的实验挂载到最后一节，确保所有实验均可从活教材进入
  const knownSectionIds = new Set(lesson.sections.map((s) => s.sectionId));
  const lastSectionId = lesson.sections[lesson.sections.length - 1]?.sectionId ?? null;

  return (
    <div data-testid="living-textbook-reader" className="relative flex h-full min-h-0 flex-1">
      <div
        ref={scrollContainerRef}
        data-testid="lesson-scroll-container"
        onMouseUp={handleMouseUp}
        onScroll={() => setSelectionPopup(null)}
        className="min-h-0 flex-1 overflow-y-auto px-6 py-7 sm:px-10"
      >
        <article className="mx-auto w-full max-w-[740px]">
          <header className="border-b border-[var(--ct-border)] pb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ct-text-3)]">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--ct-border)] bg-[var(--ct-surface)] px-2 py-0.5 font-medium text-[var(--ct-text-2)]">
                <BookOpen className="h-3.5 w-3.5 text-[var(--ct-accent-ink)]" strokeWidth={1.5} />
                <span>{lesson.discipline ?? '活教材'}</span>
              </span>
              <span data-testid="lesson-version-badge" className="font-mono tabular-nums">
                v{lesson.version}
              </span>
              <span>·</span>
              <span>{lesson.sections.length} 个章节</span>
              {lesson.citations.length > 0 ? (
                <>
                  <span>·</span>
                  <span>{lesson.citations.length} 条参考来源</span>
                </>
              ) : null}
            </div>
            <h1
              data-testid="lesson-title"
              className="mt-3 text-2xl font-semibold tracking-tight text-[var(--ct-text)]"
            >
              {lesson.title}
            </h1>
            {lesson.subtitle ? (
              <p className="mt-2 text-sm leading-relaxed text-[var(--ct-text-2)]">
                {lesson.subtitle}
              </p>
            ) : null}
          </header>

          {recentChange && recentChange.summary ? (
            <div
              data-testid="lesson-recent-change-banner"
              className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ct-accent)]/30 bg-[var(--ct-accent-soft)] px-3 py-2 text-xs text-[var(--ct-text)]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex shrink-0 items-center rounded bg-[var(--ct-accent)] px-1.5 py-0.5 text-[11px] font-medium text-white">
                  {CHANGE_BADGE_LABELS[recentChange.changeKind]}
                </span>
                <span className="truncate">{recentChange.summary}</span>
              </div>
              {onDismissRecentChange ? (
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="dismiss-lesson-change-btn"
                  onPress={onDismissRecentChange}
                  className="h-7 shrink-0 gap-1 rounded-md px-2 text-xs text-[var(--ct-accent-ink)]"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>知道了</span>
                </Button>
              ) : null}
            </div>
          ) : null}

          <div className="mt-6 space-y-8">
            {lesson.sections.map((section, idx) => {
              const sectionLabs = labs.filter(
                (lab) =>
                  lab.sectionId === section.sectionId ||
                  (!knownSectionIds.has(lab.sectionId) && section.sectionId === lastSectionId),
              );
              const isScrollHighlighted = highlightedSectionId === section.sectionId;
              const isChangedSection = Boolean(
                recentChange?.sectionIds.includes(section.sectionId),
              );
              const isHighlighted = isScrollHighlighted || isChangedSection;

              return (
                <section
                  key={section.sectionId}
                  id={`lesson-section-${section.sectionId}`}
                  data-section-id={section.sectionId}
                  data-section-title={section.title}
                  data-testid={`lesson-section-${section.sectionId}`}
                  data-highlighted={isHighlighted ? 'true' : 'false'}
                  data-change-kind={isChangedSection ? recentChange?.changeKind : undefined}
                  className={`group scroll-mt-6 rounded-xl transition-colors ${
                    isHighlighted
                      ? 'border-l-2 border-[var(--ct-accent)] bg-[var(--ct-accent-soft)]/45 px-4 py-3'
                      : ''
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-baseline gap-2.5">
                      <span className="font-mono text-xs tabular-nums text-[var(--ct-text-3)]">
                        §{idx + 1}
                      </span>
                      <h2 className="text-lg font-semibold tracking-tight text-[var(--ct-text)]">
                        {section.title}
                      </h2>
                      {isChangedSection && recentChange ? (
                        <span
                          data-testid={`lesson-section-change-badge-${section.sectionId}`}
                          className="inline-flex shrink-0 items-center rounded border border-[var(--ct-accent)]/35 bg-[var(--ct-accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ct-accent-ink)]"
                        >
                          {CHANGE_BADGE_LABELS[recentChange.changeKind]}
                        </span>
                      ) : null}
                    </div>

                    {onQuoteSelection ? (
                      <button
                        type="button"
                        data-testid={`section-ask-btn-${section.sectionId}`}
                        onClick={() =>
                          onQuoteSelection({
                            sectionId: section.sectionId,
                            sectionTitle: section.title,
                            excerpt: section.markdown.slice(0, 120).replace(/\n+/g, ' ').trim(),
                            intent: 'ask',
                          })
                        }
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-transparent px-2 text-xs text-[var(--ct-text-3)] opacity-0 transition-all group-hover:opacity-100 hover:border-[var(--ct-border)] hover:bg-[var(--ct-surface)] hover:text-[var(--ct-text)] focus-visible:opacity-100"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>问这节</span>
                      </button>
                    ) : null}
                  </div>

                  <MarkdownContent
                    markdown={section.markdown}
                    theme={theme}
                    citations={lesson.citations}
                    onCitationClick={handleCitationClick}
                  />

                  {sectionLabs.map((lab) => (
                    <LabAnchorCard
                      key={lab.id}
                      lab={lab}
                      isActive={activeLabId === lab.id}
                      isCompact={isCompact}
                      onOpenLab={onOpenLab}
                      onSplitLab={onSplitLab}
                    />
                  ))}
                </section>
              );
            })}
          </div>

          {lesson.citations.length > 0 ? (
            <section
              aria-label="参考来源"
              data-testid="lesson-citations-list"
              className="mt-10 border-t border-[var(--ct-border)] pt-6"
            >
              <h3 className="text-xs font-semibold tracking-wide text-[var(--ct-text-3)] uppercase">
                参考来源
              </h3>
              <ol className="mt-3 space-y-2">
                {lesson.citations.map((citation) => {
                  const isFocused = highlightedCitationIndex === citation.index;
                  return (
                    <li
                      key={citation.index}
                      id={`lesson-citation-${citation.index}`}
                      data-testid={`lesson-citation-${citation.index}`}
                      data-highlighted={isFocused ? 'true' : 'false'}
                      className={`scroll-mt-6 rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                        isFocused
                          ? 'border-[var(--ct-accent)] bg-[var(--ct-accent-soft)]'
                          : 'border-[var(--ct-border)] bg-[var(--ct-surface)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <a
                            href={citation.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 font-medium text-[var(--ct-text)] hover:text-[var(--ct-accent-ink)]"
                          >
                            <span className="font-mono text-[var(--ct-accent-ink)]">
                              [{citation.index}]
                            </span>
                            <span className="truncate">{citation.title}</span>
                            <ExternalLink
                              className="h-3 w-3 shrink-0 opacity-70"
                              strokeWidth={1.5}
                            />
                          </a>
                          <div className="mt-0.5 font-mono text-[11px] text-[var(--ct-text-3)]">
                            {citation.domain}
                          </div>
                          {citation.snippet ? (
                            <p className="mt-1 leading-relaxed text-[var(--ct-text-2)]">
                              {citation.snippet}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ) : null}
        </article>
      </div>

      {selectionPopup ? (
        <div
          data-testid="selection-action-bar"
          style={{ top: selectionPopup.top, left: selectionPopup.left }}
          className="absolute z-30 flex items-center gap-1 rounded-lg border border-[var(--ct-border-strong)] bg-[var(--ct-surface)] p-1 shadow-lg"
        >
          <button
            type="button"
            data-testid="selection-ask-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => emitSelectionAction('ask')}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--ct-text)] transition-colors hover:bg-[var(--ct-accent-soft)] hover:text-[var(--ct-accent-ink)]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>问私教</span>
          </button>
          <button
            type="button"
            data-testid="selection-example-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => emitSelectionAction('example')}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--ct-text-2)] transition-colors hover:bg-[var(--ct-surface-2)] hover:text-[var(--ct-text)]"
          >
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>补充举例</span>
          </button>
        </div>
      ) : null}

      {tocOpen ? (
        <aside
          aria-label="活教材章节目录"
          data-testid="lesson-toc-drawer"
          className="absolute inset-y-0 right-0 z-20 flex w-64 flex-col border-l border-[var(--ct-border)] bg-[var(--ct-surface)] shadow-lg"
        >
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--ct-border)] px-3">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--ct-text)]">
              <ListTree className="h-3.5 w-3.5 text-[var(--ct-text-2)]" strokeWidth={1.5} />
              <span>章节目录</span>
            </span>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="关闭章节目录"
              data-testid="lesson-toc-close-btn"
              onPress={onCloseToc}
              className="h-7 w-7 rounded-lg"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto p-2">
            <ul className="space-y-1">
              {lesson.sections.map((section, idx) => (
                <li key={section.sectionId}>
                  <button
                    type="button"
                    data-testid={`lesson-toc-item-${section.sectionId}`}
                    onClick={() => handleTocJump(section.sectionId)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--ct-text-2)] transition-colors hover:bg-[var(--ct-surface-2)] hover:text-[var(--ct-text)]"
                  >
                    <span className="font-mono text-[11px] text-[var(--ct-text-3)]">
                      §{idx + 1}
                    </span>
                    <span className="truncate">{section.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      ) : null}
    </div>
  );
}
