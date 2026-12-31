import type { LessonCitation, ThemeMode } from '@code-tutor/shared';
import {
  Children,
  cloneElement,
  createContext,
  Fragment,
  isValidElement,
  memo,
  useContext,
  useMemo,
  type ComponentProps,
  type ReactNode,
} from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { MermaidBlock } from './MermaidBlock';

interface MarkdownContentProps {
  markdown: string;
  theme: ThemeMode;
  citations: LessonCitation[];
  onCitationClick?: (index: number) => void;
}

const CITATION_TOKEN_RE = /\[(\d+)\]/g;

/**
 * 将普通文本子节点中的行内角标引用（如 `[1]`、`[2]`）转换为可点击跳转文末参考来源的交互元素。
 * @param children React 子节点树
 * @param citationMap 按编号索引的来源映射表
 * @param onCitationClick 点击角标时的定位回调
 * @returns
 */
function decorateCitations(
  children: ReactNode,
  citationMap: Map<number, LessonCitation>,
  onCitationClick?: (index: number) => void,
): ReactNode {
  if (citationMap.size === 0) return children;

  return Children.map(children, (child, childIdx) => {
    if (typeof child === 'string') {
      const parts: ReactNode[] = [];
      let lastIndex = 0;
      CITATION_TOKEN_RE.lastIndex = 0;
      let match: RegExpExecArray | null = CITATION_TOKEN_RE.exec(child);

      while (match !== null) {
        const idx = Number.parseInt(match[1] ?? '', 10);
        const citation = citationMap.get(idx);
        if (citation) {
          if (match.index > lastIndex) {
            parts.push(child.slice(lastIndex, match.index));
          }
          parts.push(
            <a
              key={`cit-${childIdx}-${match.index}-${idx}`}
              href={`#lesson-citation-${idx}`}
              data-testid={`inline-citation-${idx}`}
              title={`${citation.title} (${citation.domain})`}
              onClick={(event) => {
                event.preventDefault();
                onCitationClick?.(idx);
              }}
              className="mx-0.5 inline-flex -translate-y-0.5 items-center rounded border border-[var(--ct-accent)]/30 bg-[var(--ct-accent-soft)] px-1 py-0 font-mono text-[11px] leading-tight font-medium text-[var(--ct-accent-ink)] no-underline transition-colors hover:border-[var(--ct-accent)] hover:bg-[var(--ct-accent)] hover:text-white"
            >
              [{idx}]
            </a>,
          );
          lastIndex = match.index + match[0].length;
        }
        match = CITATION_TOKEN_RE.exec(child);
      }

      if (parts.length === 0) return child;
      if (lastIndex < child.length) {
        parts.push(child.slice(lastIndex));
      }
      return <Fragment key={`cit-frag-${childIdx}`}>{parts}</Fragment>;
    }

    if (isValidElement<{ children?: ReactNode }>(child)) {
      // 不处理代码块、链接内部文本，避免破坏代码字面量或已有超链接
      if (child.type === 'code' || child.type === 'pre' || child.type === 'a') {
        return child;
      }
      if (child.props.children !== undefined) {
        return cloneElement(child, {
          children: decorateCitations(child.props.children, citationMap, onCitationClick),
        });
      }
    }

    return child;
  });
}

interface MarkdownRenderContextValue {
  citationMap: Map<number, LessonCitation>;
  onCitationClick?: (index: number) => void;
  theme: ThemeMode;
}

const MarkdownRenderContext = createContext<MarkdownRenderContextValue>({
  citationMap: new Map(),
  theme: 'dark',
});

function MarkdownParagraph({ children, ...props }: ComponentProps<'p'> & ExtraProps) {
  const { citationMap, onCitationClick } = useContext(MarkdownRenderContext);
  return <p {...props}>{decorateCitations(children, citationMap, onCitationClick)}</p>;
}

function MarkdownListItem({ children, ...props }: ComponentProps<'li'> & ExtraProps) {
  const { citationMap, onCitationClick } = useContext(MarkdownRenderContext);
  return <li {...props}>{decorateCitations(children, citationMap, onCitationClick)}</li>;
}

function MarkdownTableCell({ children, ...props }: ComponentProps<'td'> & ExtraProps) {
  const { citationMap, onCitationClick } = useContext(MarkdownRenderContext);
  return <td {...props}>{decorateCitations(children, citationMap, onCitationClick)}</td>;
}

function MarkdownBlockquote({ children, ...props }: ComponentProps<'blockquote'> & ExtraProps) {
  const { citationMap, onCitationClick } = useContext(MarkdownRenderContext);
  return (
    <blockquote {...props}>{decorateCitations(children, citationMap, onCitationClick)}</blockquote>
  );
}

function MarkdownLink({ href, children, ...props }: ComponentProps<'a'> & ExtraProps) {
  return (
    <a
      {...props}
      href={href}
      target={href?.startsWith('#') ? undefined : '_blank'}
      rel={href?.startsWith('#') ? undefined : 'noopener noreferrer'}
    >
      {children}
    </a>
  );
}

function MarkdownPre({ children }: ComponentProps<'pre'> & ExtraProps) {
  const { theme } = useContext(MarkdownRenderContext);
  // 若子元素为 mermaid 代码块，直接解包交由 MermaidBlock 渲染
  const firstChild = Children.toArray(children)[0];
  if (
    isValidElement<{ className?: string; children?: ReactNode }>(firstChild) &&
    typeof firstChild.props.className === 'string' &&
    firstChild.props.className.includes('language-mermaid')
  ) {
    const rawCode = String(firstChild.props.children ?? '');
    return <MermaidBlock code={rawCode} theme={theme} />;
  }
  return <pre className="ct-code-block">{children}</pre>;
}

function MarkdownCode({ className, children, ...props }: ComponentProps<'code'> & ExtraProps) {
  const isBlock = Boolean(className);
  if (!isBlock) {
    return (
      <code className="ct-inline-code" {...props}>
        {children}
      </code>
    );
  }
  return (
    <code className={className} {...props}>
      {children}
    </code>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  p: MarkdownParagraph,
  li: MarkdownListItem,
  td: MarkdownTableCell,
  blockquote: MarkdownBlockquote,
  a: MarkdownLink,
  pre: MarkdownPre,
  code: MarkdownCode,
};

export const MarkdownContent = memo(function MarkdownContent({
  markdown,
  theme,
  citations,
  onCitationClick,
}: MarkdownContentProps) {
  const citationMap = useMemo(() => {
    const map = new Map<number, LessonCitation>();
    for (const citation of citations) {
      map.set(citation.index, citation);
    }
    return map;
  }, [citations]);

  const renderContext = useMemo(
    () => ({ citationMap, onCitationClick, theme }),
    [citationMap, onCitationClick, theme],
  );

  return (
    <div className="ct-prose">
      <MarkdownRenderContext.Provider value={renderContext}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
          components={MARKDOWN_COMPONENTS}
        >
          {markdown}
        </ReactMarkdown>
      </MarkdownRenderContext.Provider>
    </div>
  );
});
