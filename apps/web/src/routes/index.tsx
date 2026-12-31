import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import {
  ArrowRight,
  ArrowUpRight,
  FlaskConical,
  Github,
  MessageSquare,
  Moon,
  Network,
  Sun,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { BrandWordmark } from '../components/BrandWordmark';
import { LandingHeroVisual } from '../components/LandingHeroVisual';
import { LandingLiveDemos } from '../components/LandingLiveDemos';
import { DEMO_CATALOG_LIST } from '../demos/catalog';
import { useLandingTheme } from '../state/landing-theme';
import { useIsClient } from '../state/use-is-client';

const GITHUB_URL = 'https://github.com/xiaodye/warm-tutor';
const DEPLOY_DOC_URL = `${GITHUB_URL}/blob/main/docs/deploy-mac-mini.md`;
const LICENSE_URL = `${GITHUB_URL}/blob/main/LICENSE`;

const LANDING_TITLE = 'WarmTutor — 面向硬核概念的跨学科学习工作台';
/** 公开站点的绝对 OG 图片地址；自托管部署时替换为自身域名 */
const OG_IMAGE_URL = 'https://tutor.x-pages.cc.cd/og-image.png';
const LANDING_DESCRIPTION =
  'WarmTutor 是面向计算机、数学、物理、金融等硬核概念的学习工作台：苏格拉底式私教、双向交互课件与可审查记忆图谱，把追问、推演与长期记忆连成闭环。免登录即可体验 5 套内置示例。';

interface LandingSearch {
  /** 旧 Demo 链接携带的内置示例标识，命中时重定向到 /app */
  demo?: string;
}

interface CapabilityItem {
  /** 能力编号与英文标签 */
  tag: string;
  /** 能力标题 */
  title: string;
  /** 能力说明 */
  description: string;
  /** 补充细节与边界说明 */
  detail: string;
  /** 能力图标 */
  icon: typeof MessageSquare;
}

interface LearningLoopStep {
  /** 闭环步骤序号 */
  step: string;
  /** 步骤名称 */
  title: string;
  /** 步骤说明 */
  description: string;
}

const CAPABILITIES: CapabilityItem[] = [
  {
    tag: '01 · SOCRATIC TUTOR',
    title: '苏格拉底式私教',
    description: '不急着给出结论，而是结合你正在看的课件与操作状态继续追问，把理解缺口暴露出来。',
    detail:
      '卡住、完成实验或重复出错等里程碑会触发针对性点拨；真实 AI 教学由主对话 Agent 完成，内置示例使用本地引导回复。',
    icon: MessageSquare,
  },
  {
    tag: '02 · INTERACTIVE LAB',
    title: '双向交互课件与自修复',
    description:
      '课件不只是被观看：画布里的拖拽、调参与步进会通过 window.TutorBridge 回流给私教，算法步骤可与代码逻辑同屏对照。',
    detail: '沙箱异常会被捕获并回传后端尝试修复（最多 2 次自动修复），避免生成式界面直接白屏。',
    icon: FlaskConical,
  },
  {
    tag: '03 · MEMORY GRAPH',
    title: '可审查的记忆图谱',
    description:
      '把关键结论沉淀为带前置依赖与证据链的概念节点，用 FSRS 安排复习，而不是黑盒文本摘要。',
    detail: '复习推荐会沿依赖边回溯底层前置弱项；每个节点可查看证据链并手动修正掌握度。',
    icon: Network,
  },
];

const LEARNING_LOOP: LearningLoopStep[] = [
  {
    step: '01',
    title: '诊断',
    description: '先通过问题与既有掌握度暴露理解缺口，确定从哪里开始，而不是从头再讲一遍。',
  },
  {
    step: '02',
    title: '实验',
    description: '在可单步推演、可调参的交互课件里动手验证，让抽象概念变成可观察的状态变化。',
  },
  {
    step: '03',
    title: '记忆',
    description: '把关键结论沉淀为带前置依赖与证据链的记忆节点，形成可计算、可审查的知识结构。',
  },
  {
    step: '04',
    title: '复习',
    description: '按 FSRS 记忆曲线在到期时回顾，并沿前置依赖优先补齐最底层的薄弱环节。',
  },
];

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): LandingSearch => ({
    demo: typeof search.demo === 'string' ? search.demo : undefined,
  }),
  beforeLoad: ({ search }) => {
    // 旧 /?demo=<id> 链接在渲染落地页前由服务端重定向到工作台入口
    if (search.demo) {
      throw redirect({ to: '/app', search: { demo: search.demo } });
    }
  },
  head: () => ({
    meta: [
      { title: LANDING_TITLE },
      { name: 'description', content: LANDING_DESCRIPTION },
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: 'WarmTutor' },
      { property: 'og:title', content: LANDING_TITLE },
      { property: 'og:description', content: LANDING_DESCRIPTION },
      { property: 'og:locale', content: 'zh_CN' },
      { property: 'og:image', content: OG_IMAGE_URL },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { property: 'og:image:alt', content: LANDING_TITLE },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: LANDING_TITLE },
      { name: 'twitter:description', content: LANDING_DESCRIPTION },
      { name: 'twitter:image', content: OG_IMAGE_URL },
      { name: 'twitter:image:alt', content: LANDING_TITLE },
    ],
  }),
  component: LandingPage,
});

function SectionHeading({
  eyebrow,
  titleId,
  title,
  description,
}: {
  eyebrow: string;
  titleId: string;
  title: string;
  description: string;
}) {
  return (
    <div className="max-w-2xl">
      <p className="font-mono text-[11px] tracking-[0.18em] text-(--ct-accent-ink) uppercase">
        {eyebrow}
      </p>
      <h2
        id={titleId}
        className="mt-3 text-2xl font-semibold tracking-tight text-(--ct-text) sm:text-3xl"
      >
        {title}
      </h2>
      <p className="mt-3 text-sm leading-7 text-(--ct-text-2)">{description}</p>
    </div>
  );
}

function DemoCard({ demo, index }: { demo: (typeof DEMO_CATALOG_LIST)[number]; index: number }) {
  return (
    <Link
      to="/app"
      search={{ demo: demo.id }}
      data-testid={`landing-demo-${demo.id}`}
      className={`group flex min-w-0 flex-col rounded-2xl border border-(--ct-border) bg-(--ct-surface) p-5 transition-colors hover:border-(--ct-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent) ${
        index < 3 ? 'lg:col-span-2' : 'lg:col-span-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-md border border-(--ct-border) bg-(--ct-surface-2) px-1.5 py-0.5 font-mono text-[10px] text-(--ct-text-2)">
          {demo.subject}
        </span>
        <span className="font-mono text-[10px] tabular-nums text-(--ct-text-3)">
          {String(index + 1).padStart(2, '0')}
        </span>
      </div>
      <h3 className="mt-4 text-base font-medium text-(--ct-text)">{demo.title}</h3>
      <p className="mt-1 font-mono text-[11px] text-(--ct-text-3)">{demo.category}</p>
      <p className="mt-3 flex-1 text-xs leading-6 text-(--ct-text-2)">{demo.summary}</p>
      <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-(--ct-accent-ink)">
        打开示例
        <ArrowRight
          className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
          strokeWidth={1.5}
        />
      </span>
    </Link>
  );
}

function LandingPage() {
  const { resolved, toggle } = useLandingTheme();
  const isClient = useIsClient();

  return (
    <div
      data-testid="landing-page"
      className="min-h-full overflow-x-clip bg-(--ct-bg) text-(--ct-text)"
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[60] focus:rounded-lg focus:bg-(--ct-surface) focus:px-3 focus:py-2 focus:text-xs focus:text-(--ct-text) focus:outline-2 focus:outline-(--ct-accent)"
      >
        跳到主要内容
      </a>

      <header
        data-testid="landing-header"
        className="sticky top-0 z-50 border-b border-(--ct-border) bg-(--ct-bg)/85 backdrop-blur"
      >
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link
            to="/"
            aria-label="WarmTutor 公开主页"
            className="inline-flex shrink-0 items-center gap-2 rounded-lg text-sm font-medium text-(--ct-text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
          >
            <BrandMark />
            <BrandWordmark className="text-(--ct-text)" />
          </Link>

          <nav
            aria-label="页面区块导航"
            className="ml-4 hidden items-center gap-5 text-xs text-(--ct-text-2) lg:flex"
          >
            <a href="#live" className="transition-colors hover:text-(--ct-text)">
              亲手试试
            </a>
            <a href="#demos" className="transition-colors hover:text-(--ct-text)">
              内置示例
            </a>
            <a href="#capabilities" className="transition-colors hover:text-(--ct-text)">
              核心能力
            </a>
            <a href="#loop" className="transition-colors hover:text-(--ct-text)">
              学习闭环
            </a>
            <a href="#open-source" className="transition-colors hover:text-(--ct-text)">
              开源与自托管
            </a>
          </nav>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="在 GitHub 查看 WarmTutor 源码"
              className="hidden h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-(--ct-text-2) transition-colors hover:bg-(--ct-surface-2) hover:text-(--ct-text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent) md:inline-flex"
            >
              <Github className="h-4 w-4" strokeWidth={1.5} />
              <span className="hidden xl:inline">GitHub</span>
            </a>

            <button
              type="button"
              data-testid="landing-theme-toggle"
              onClick={toggle}
              disabled={!isClient}
              aria-label={resolved === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              title={resolved === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-(--ct-border) bg-(--ct-surface) text-(--ct-text-2) transition-colors hover:border-(--ct-border-strong) hover:text-(--ct-text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent) disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sun className="landing-theme-icon-sun h-4 w-4" strokeWidth={1.5} />
              <Moon className="landing-theme-icon-moon h-4 w-4" strokeWidth={1.5} />
            </button>

            <Link
              to="/login"
              className="inline-flex h-8 shrink-0 items-center rounded-lg px-2 text-xs text-(--ct-text-2) transition-colors hover:text-(--ct-text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
            >
              <span className="hidden sm:inline">登录 / 注册</span>
              <span className="sm:hidden">登录</span>
            </Link>

            <Link
              to="/app"
              className="hidden h-8 shrink-0 items-center rounded-lg border border-(--ct-border) bg-(--ct-surface) px-3 text-xs font-medium text-(--ct-text) transition-colors hover:border-(--ct-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent) md:inline-flex"
            >
              打开工作台
            </Link>

            <Link
              to="/app"
              search={{ demo: 'dijkstra' }}
              className="inline-flex h-8 shrink-0 items-center rounded-lg bg-(--ct-accent) px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-(--ct-accent-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent) sm:px-3 sm:text-xs"
            >
              免登录体验示例
            </Link>
          </div>
        </div>
      </header>

      <main id="main">
        <section
          data-testid="landing-hero"
          className="relative overflow-hidden border-b border-(--ct-border)"
        >
          <div className="relative mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)] lg:items-center lg:gap-10 lg:py-24">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-2 rounded-full border border-(--ct-border) bg-(--ct-surface) px-3 py-1 font-mono text-[11px] text-(--ct-text-2)">
                <span className="h-1.5 w-1.5 rounded-full bg-(--ct-accent-ink)" />
                跨学科硬核概念学习工作台
              </p>
              <h1 className="mt-5 text-3xl leading-tight font-semibold tracking-tight text-balance text-(--ct-text) sm:text-4xl lg:text-5xl">
                把硬核概念，学成可推演、可复习的长期记忆
              </h1>
              <p className="mt-5 max-w-xl text-sm leading-7 text-(--ct-text-2) sm:text-base">
                WarmTutor 用苏格拉底式追问、双向交互课件与可审查记忆图谱，把「追问 → 动手推演 →
                记住」连成学习闭环。围绕计算机、数学、物理、金融等需要推演与实验的主题展开。
              </p>
              <p className="mt-3 max-w-xl text-xs leading-6 text-(--ct-text-3)">
                免配置 API Key 即可体验 5 套内置示例；真实 AI 教学需登录并在设置中配置模型。
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  to="/app"
                  search={{ demo: 'dijkstra' }}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-(--ct-accent) px-4 text-sm font-medium text-white transition-colors hover:bg-(--ct-accent-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
                >
                  免登录体验示例
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                </Link>
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-(--ct-border) bg-(--ct-surface) px-4 text-sm font-medium text-(--ct-text) transition-colors hover:border-(--ct-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
                >
                  <Github className="h-4 w-4" strokeWidth={1.5} />
                  在 GitHub 查看源码
                </a>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-(--ct-text-3)">
                <a
                  href="#live"
                  className="inline-flex items-center gap-1 text-(--ct-accent-ink) hover:underline"
                >
                  <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.5} />
                  亲手试一试
                </a>
                <span aria-hidden="true" className="text-(--ct-border-strong)">
                  /
                </span>
                <Link
                  to="/app"
                  className="inline-flex items-center gap-1 text-(--ct-accent-ink) hover:underline"
                >
                  打开工作台
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
                <span aria-hidden="true" className="text-(--ct-border-strong)">
                  /
                </span>
                <Link to="/login" className="transition-colors hover:text-(--ct-text)">
                  登录 / 注册
                </Link>
              </div>
            </div>

            <div className="min-w-0">
              <LandingHeroVisual />
            </div>
          </div>
        </section>

        <section
          id="live"
          data-testid="landing-live"
          aria-labelledby="live-heading"
          className="scroll-mt-14 border-b border-(--ct-border)"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <SectionHeading
              eyebrow="亲手试试 / LIVE LABS"
              titleId="live-heading"
              title="不用登录，直接在上面动手"
              description="下面运行的是应用内置的真实交互课件，不是录屏或静态图：点单步推演、拖滑块、改参数，立刻看到状态变化。选中一套示例后，还可以进入完整工作台查看对应活教材与私教引导。"
            />
            <div className="mt-10">
              <LandingLiveDemos theme={resolved} />
            </div>
          </div>
        </section>

        <section
          id="demos"
          data-testid="landing-demos"
          aria-labelledby="demos-heading"
          className="scroll-mt-14 border-b border-(--ct-border)"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <SectionHeading
              eyebrow="内置示例 / DEMOS"
              titleId="demos-heading"
              title="5 套内置示例，打开就能动手"
              description="这些示例已随应用内置，访客无需登录、无需 API Key。每套都包含活教材与交互课件，可直接单步推演或调参观察。"
            />

            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              {DEMO_CATALOG_LIST.map((demo, index) => (
                <DemoCard key={demo.id} demo={demo} index={index} />
              ))}
            </div>

            <p className="mt-6 flex items-start gap-2 rounded-xl border border-(--ct-border) bg-(--ct-surface) px-4 py-3 text-xs leading-6 text-(--ct-text-2)">
              <span className="mt-0.5 shrink-0 rounded border border-(--ct-border) bg-(--ct-surface-2) px-1.5 py-0.5 font-mono text-[10px] text-(--ct-amber)">
                边界
              </span>
              <span>
                免 API Key 仅限内置示例：示例使用本地引导回复，不调用真实模型。真实 AI
                教学需要登录账号，并在设置中安全保存模型 API Key。
              </span>
            </p>
          </div>
        </section>

        <section
          id="capabilities"
          data-testid="landing-capabilities"
          aria-labelledby="capabilities-heading"
          className="scroll-mt-14 border-b border-(--ct-border)"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <SectionHeading
              eyebrow="核心差异 / CAPABILITIES"
              titleId="capabilities-heading"
              title="不是只给答案的聊天框"
              description="WarmTutor 把追问、推演与记忆连成一套学习流程，让每一次卡壳都能被看见、被定位、被复习。"
            />

            <div className="mt-10 grid gap-3 md:grid-cols-3">
              {CAPABILITIES.map((capability) => {
                const Icon = capability.icon;
                return (
                  <article
                    key={capability.title}
                    className="min-w-0 rounded-2xl border border-(--ct-border) bg-(--ct-surface) p-5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-(--ct-border) bg-(--ct-surface-2) text-(--ct-accent-ink)">
                        <Icon className="h-4 w-4" strokeWidth={1.5} />
                      </span>
                      <span className="font-mono text-[10px] tracking-[0.12em] text-(--ct-text-3)">
                        {capability.tag}
                      </span>
                    </div>
                    <h3 className="mt-4 text-base font-medium text-(--ct-text)">
                      {capability.title}
                    </h3>
                    <p className="mt-2 text-xs leading-6 text-(--ct-text-2)">
                      {capability.description}
                    </p>
                    <p className="mt-3 border-t border-(--ct-border) pt-3 text-xs leading-6 text-(--ct-text-3)">
                      {capability.detail}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section
          id="loop"
          data-testid="landing-loop"
          aria-labelledby="loop-heading"
          className="scroll-mt-14 border-b border-(--ct-border)"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <SectionHeading
              eyebrow="学习闭环 / LOOP"
              titleId="loop-heading"
              title="诊断 → 实验 → 记忆 → 复习"
              description="一次学习如何沉淀为长期记忆：先用问题暴露缺口，再动手推演，最后进入可审查的记忆与复习。"
            />

            <ol className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {LEARNING_LOOP.map((item) => (
                <li
                  key={item.step}
                  className="min-w-0 rounded-2xl border border-(--ct-border) bg-(--ct-surface) p-5"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-(--ct-accent-ink)">
                      STEP {item.step}
                    </span>
                    <span className="h-px flex-1 bg-(--ct-border)" />
                  </div>
                  <h3 className="mt-4 text-base font-medium text-(--ct-text)">{item.title}</h3>
                  <p className="mt-2 text-xs leading-6 text-(--ct-text-2)">{item.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          id="open-source"
          data-testid="landing-open-source"
          aria-labelledby="open-source-heading"
          className="scroll-mt-14 border-b border-(--ct-border)"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="grid gap-8 rounded-2xl border border-(--ct-border-strong) bg-(--ct-surface) p-6 sm:p-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
              <div className="min-w-0">
                <p className="font-mono text-[11px] tracking-[0.18em] text-(--ct-accent-ink) uppercase">
                  开源与自托管 / OPEN SOURCE
                </p>
                <h2
                  id="open-source-heading"
                  className="mt-3 text-2xl font-semibold tracking-tight text-(--ct-text) sm:text-3xl"
                >
                  MIT 开源，可以自己部署
                </h2>
                <p className="mt-3 text-sm leading-7 text-(--ct-text-2)">
                  WarmTutor 以 MIT 许可证开源，源码与部署文档都在公开仓库中。本地启动需要 Node
                  22+、pnpm 与 Docker Compose，可用一条开发命令同时启动后端、Worker 与前端。
                </p>
                <p className="mt-4 font-mono text-[10px] tracking-[0.12em] text-(--ct-text-3)">
                  MIT License · TanStack Start SSR · Hono · PostgreSQL · Redis
                </p>
              </div>

              <div className="flex min-w-0 flex-col gap-2">
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center justify-between gap-2 rounded-lg border border-(--ct-border) bg-(--ct-surface-2) px-3 text-xs font-medium text-(--ct-text) transition-colors hover:border-(--ct-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
                >
                  <span className="inline-flex items-center gap-2">
                    <Github className="h-4 w-4" strokeWidth={1.5} />
                    GitHub 仓库
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-(--ct-text-3)" strokeWidth={1.5} />
                </a>
                <a
                  href={DEPLOY_DOC_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center justify-between gap-2 rounded-lg border border-(--ct-border) bg-(--ct-surface-2) px-3 text-xs font-medium text-(--ct-text) transition-colors hover:border-(--ct-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
                >
                  <span>部署文档</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-(--ct-text-3)" strokeWidth={1.5} />
                </a>
                <a
                  href={LICENSE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center justify-between gap-2 rounded-lg border border-(--ct-border) bg-(--ct-surface-2) px-3 text-xs font-medium text-(--ct-text) transition-colors hover:border-(--ct-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
                >
                  <span>MIT License</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-(--ct-text-3)" strokeWidth={1.5} />
                </a>
              </div>
            </div>
          </div>
        </section>

        <section
          data-testid="landing-final-cta"
          aria-labelledby="start-heading"
          className="scroll-mt-14 border-b border-(--ct-border)"
        >
          <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6 sm:py-20">
            <p className="font-mono text-[11px] tracking-[0.18em] text-(--ct-accent-ink) uppercase">
              现在开始
            </p>
            <h2
              id="start-heading"
              className="mt-3 text-2xl font-semibold tracking-tight text-(--ct-text) sm:text-3xl"
            >
              先用一套内置示例验证，再决定要不要配置模型
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-7 text-(--ct-text-2)">
              免登录即可进入 Dijkstra / A* 寻路实验。想继续使用真实 AI
              教学时，再注册账号并在设置中保存模型 API Key。
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/app"
                search={{ demo: 'dijkstra' }}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-(--ct-accent) px-4 text-sm font-medium text-white transition-colors hover:bg-(--ct-accent-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
              >
                体验内置示例
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-(--ct-border) bg-(--ct-surface) px-4 text-sm font-medium text-(--ct-text) transition-colors hover:border-(--ct-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ct-accent)"
              >
                <Github className="h-4 w-4" strokeWidth={1.5} />
                查看源码
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer data-testid="landing-footer" className="border-t border-(--ct-border)">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex min-w-0 items-center gap-2 text-xs text-(--ct-text-2)">
            <BrandMark />
            <BrandWordmark className="text-(--ct-text)" height={12} />
            <span className="hidden text-(--ct-text-3) sm:inline">— 面向硬核概念的学习工作台</span>
          </div>
          <nav
            aria-label="页脚导航"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-(--ct-text-2)"
          >
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-(--ct-text)"
            >
              GitHub 仓库
            </a>
            <a
              href={DEPLOY_DOC_URL}
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-(--ct-text)"
            >
              部署文档
            </a>
            <a
              href={LICENSE_URL}
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-(--ct-text)"
            >
              MIT License
            </a>
            <Link to="/login" className="transition-colors hover:text-(--ct-text)">
              登录
            </Link>
            <Link to="/app" className="transition-colors hover:text-(--ct-text)">
              打开工作台
            </Link>
          </nav>
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-8 text-[11px] text-(--ct-text-3) sm:px-6">
          © 2027 xiaodye · MIT License
        </div>
      </footer>
    </div>
  );
}
