import { MessageSquare, Network } from 'lucide-react';

/** Dijkstra 单步推演网格的一格坐标 [列, 行] */
type GridCell = [number, number];

const GRID_COLS = 9;
const GRID_ROWS = 5;
const CELL_PITCH = 38;
const CELL_SIZE = 36;
const GRID_ORIGIN_X = 40;
const GRID_ORIGIN_Y = 26;

const DIJKSTRA_PATH: GridCell[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [2, 1],
  [2, 2],
  [3, 2],
  [3, 3],
  [4, 3],
  [5, 3],
  [5, 4],
  [6, 4],
  [7, 4],
  [8, 4],
];
const DIJKSTRA_WALLS: GridCell[] = [
  [4, 0],
  [4, 1],
  [6, 2],
  [7, 2],
  [8, 2],
  [2, 4],
];
const DIJKSTRA_VISITED_EXTRA: GridCell[] = [
  [0, 1],
  [2, 0],
  [1, 2],
];
const DIJKSTRA_FRONTIER: GridCell[] = [
  [3, 1],
  [4, 2],
  [5, 2],
  [4, 4],
  [6, 3],
];
const DIJKSTRA_STEP_NODE: GridCell = [2, 2];
const DIJKSTRA_CELLS: GridCell[] = Array.from(
  { length: GRID_ROWS * GRID_COLS },
  (_, index) => [index % GRID_COLS, Math.floor(index / GRID_COLS)] as GridCell,
);

function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

const PATH_KEYS = new Set(DIJKSTRA_PATH.map(([col, row]) => cellKey(col, row)));
const WALL_KEYS = new Set(DIJKSTRA_WALLS.map(([col, row]) => cellKey(col, row)));
const VISITED_KEYS = new Set(DIJKSTRA_VISITED_EXTRA.map(([col, row]) => cellKey(col, row)));
const FRONTIER_KEYS = new Set(DIJKSTRA_FRONTIER.map(([col, row]) => cellKey(col, row)));

function cellPos(col: number, row: number): { x: number; y: number } {
  return {
    x: GRID_ORIGIN_X + col * CELL_PITCH,
    y: GRID_ORIGIN_Y + row * CELL_PITCH,
  };
}

function cellCenter(col: number, row: number): { cx: number; cy: number } {
  const { x, y } = cellPos(col, row);
  return { cx: x + CELL_SIZE / 2, cy: y + CELL_SIZE / 2 };
}

const DIJKSTRA_PATH_POINTS = DIJKSTRA_PATH.map(([col, row]) => {
  const { cx, cy } = cellCenter(col, row);
  return `${cx},${cy}`;
}).join(' ');

function buildPolyline(build: (t: number) => [number, number], count: number): string {
  return Array.from({ length: count }, (_, index) => {
    const [x, y] = build(index / (count - 1));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

const COMPOUND_NOMINAL = buildPolyline((t) => [18 + 150 * t, 68 - 52 * t ** 1.7], 30);
const COMPOUND_REAL = buildPolyline((t) => [18 + 150 * t, 68 - 38 * t ** 2.1], 30);
const DAMPED_WAVE = buildPolyline(
  (t) => [14 + 156 * t, 42 - Math.sin(t * Math.PI * 7) * 30 * Math.exp(-2.6 * t)],
  80,
);

function DijkstraCell({ col, row }: { col: number; row: number }) {
  const key = cellKey(col, row);
  const { x, y } = cellPos(col, row);
  const isWall = WALL_KEYS.has(key);
  const isPath = PATH_KEYS.has(key);
  const isVisited = VISITED_KEYS.has(key);
  const isFrontier = FRONTIER_KEYS.has(key);

  let fill = 'var(--ct-surface-2)';
  let stroke = 'var(--ct-border-strong)';
  let strokeOpacity = 0.9;

  if (isWall) {
    fill = 'var(--ct-surface-3)';
    stroke = 'var(--ct-border)';
  } else if (isPath) {
    fill = 'var(--ct-accent-soft)';
    stroke = 'var(--ct-accent)';
    strokeOpacity = 0.55;
  } else if (isVisited) {
    fill = 'var(--ct-accent-soft)';
    stroke = 'var(--ct-border-strong)';
  } else if (isFrontier) {
    fill = 'var(--ct-amber-soft)';
    stroke = 'var(--ct-amber)';
    strokeOpacity = 0.5;
  }

  return (
    <rect
      x={x}
      y={y}
      width={CELL_SIZE}
      height={CELL_SIZE}
      rx={5}
      fill={fill}
      stroke={stroke}
      strokeOpacity={strokeOpacity}
      strokeWidth={1}
    />
  );
}

function DijkstraNode({ col, row }: { col: number; row: number }) {
  const { cx, cy } = cellCenter(col, row);
  const isStart = col === 0 && row === 0;
  const isEnd = col === GRID_COLS - 1 && row === GRID_ROWS - 1;

  if (isStart || isEnd) {
    return (
      <g>
        <circle cx={cx} cy={cy} r={8} fill={isStart ? 'var(--ct-green)' : 'var(--ct-teal)'} />
        <text
          x={cx}
          y={cy + 0.5}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={9}
          fontWeight={600}
          fill="#ffffff"
        >
          {isStart ? 'S' : 'E'}
        </text>
      </g>
    );
  }

  return <circle cx={cx} cy={cy} r={3} fill="var(--ct-accent-ink)" />;
}

/**
 * 公开落地页 Hero 的“跨学科学习闭环标本”：纯 CSS/SVG，无真实 iframe 或客户端数据依赖。
 * 整体以 role="img" 提供简洁可访问描述，内部装饰细节对读屏隐藏。
 * @returns
 */
export function LandingHeroVisual() {
  const stepCenter = cellCenter(DIJKSTRA_STEP_NODE[0], DIJKSTRA_STEP_NODE[1]);

  return (
    <div
      role="img"
      aria-label="跨学科学习闭环标本：Dijkstra 单步推演网格、复利增长曲线与阻尼振动波形，以细线连接提问、推演与记住三个环节。"
      className="relative mx-auto w-full max-w-[560px] min-w-0"
    >
      <div aria-hidden="true" className="relative min-w-0">
        <div className="landing-grid-backdrop pointer-events-none absolute -inset-4" />

        <div className="relative space-y-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-(--ct-border) bg-(--ct-surface) px-2.5 py-1 font-mono text-[10px] text-(--ct-text-2)">
              <span className="h-1.5 w-1.5 rounded-full bg-(--ct-accent-ink)" />
              提问
            </span>
            <span className="h-px flex-1 bg-(--ct-border-strong)" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-(--ct-border) bg-(--ct-surface) px-2.5 py-1 font-mono text-[10px] text-(--ct-text-2)">
              <span className="h-1.5 w-1.5 rounded-full bg-(--ct-amber)" />
              推演
            </span>
            <span className="h-px flex-1 bg-(--ct-border-strong)" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-(--ct-border) bg-(--ct-surface) px-2.5 py-1 font-mono text-[10px] text-(--ct-text-2)">
              <span className="h-1.5 w-1.5 rounded-full bg-(--ct-teal)" />
              记住
            </span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-(--ct-border-strong) bg-(--ct-surface) p-3 shadow-2xl shadow-black/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-(--ct-border) bg-(--ct-surface-2) px-1.5 py-0.5 font-mono text-[10px] text-(--ct-accent-ink)">
                  Dijkstra / A*
                </span>
                <span className="font-mono text-[10px] text-(--ct-text-3)">step 07</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-(--ct-text-3)">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-sm bg-(--ct-accent-soft) outline outline-(--ct-accent)/50" />
                  已访问
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-sm bg-(--ct-amber)" />
                  frontier
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-sm bg-(--ct-accent-ink)" />
                  路径
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-sm bg-(--ct-surface-3)" />
                  障碍
                </span>
              </div>
            </div>

            <svg
              viewBox="0 0 420 228"
              className="mt-2 h-auto w-full"
              preserveAspectRatio="xMidYMid meet"
            >
              <g>
                {DIJKSTRA_CELLS.map(([col, row]) => (
                  <DijkstraCell key={cellKey(col, row)} col={col} row={row} />
                ))}
              </g>

              <polyline
                points={DIJKSTRA_PATH_POINTS}
                fill="none"
                stroke="var(--ct-accent)"
                strokeOpacity={0.35}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                className="landing-flow-line"
                points={DIJKSTRA_PATH_POINTS}
                fill="none"
                stroke="var(--ct-accent-ink)"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              <circle
                className="landing-step-pulse"
                cx={stepCenter.cx}
                cy={stepCenter.cy}
                r={15}
                fill="none"
                stroke="var(--ct-amber)"
                strokeWidth={1.5}
              />
              <circle cx={stepCenter.cx} cy={stepCenter.cy} r={4.5} fill="var(--ct-amber)" />

              <g>
                {DIJKSTRA_PATH.map(([col, row]) => (
                  <DijkstraNode key={cellKey(col, row)} col={col} row={row} />
                ))}
              </g>
            </svg>

            <div className="mt-2 flex flex-col gap-1 rounded-lg border border-(--ct-border) bg-(--ct-code-bg) px-2.5 py-2 font-mono text-[10px] leading-5 text-(--ct-text-2) sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span className="min-w-0 break-words">
                frontier · (3,1) g=3 · (4,2) g=5 · (5,2) g=5 · (6,3) g=7
              </span>
              <span className="shrink-0 text-(--ct-accent-ink)">弹出 (2,2) g=3</span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-2xl border border-(--ct-border) bg-(--ct-surface) p-3">
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-(--ct-text-3)">
                <span className="text-(--ct-teal)">金融 · 复利</span>
                <span>复利增长与 72 法则</span>
              </div>
              <svg viewBox="0 0 180 84" className="mt-2 h-auto w-full">
                <line x1="18" y1="74" x2="172" y2="74" stroke="var(--ct-border-strong)" />
                <line x1="18" y1="12" x2="18" y2="74" stroke="var(--ct-border-strong)" />
                <polyline
                  points={COMPOUND_NOMINAL}
                  fill="none"
                  stroke="var(--ct-accent-ink)"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                />
                <polyline
                  points={COMPOUND_REAL}
                  fill="none"
                  stroke="var(--ct-teal)"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            <div className="min-w-0 rounded-2xl border border-(--ct-border) bg-(--ct-surface) p-3">
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-(--ct-text-3)">
                <span className="text-(--ct-amber)">物理 · 阻尼</span>
                <span>简谐振动与阻尼</span>
              </div>
              <svg viewBox="0 0 180 84" className="mt-2 h-auto w-full">
                <line x1="10" y1="42" x2="172" y2="42" stroke="var(--ct-border-strong)" />
                <polyline
                  points={DAMPED_WAVE}
                  fill="none"
                  stroke="var(--ct-amber)"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>

          <div className="relative z-10 -mt-6 grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-xl border border-(--ct-border-strong) bg-(--ct-surface) p-3 shadow-xl shadow-black/10">
              <div className="flex items-center gap-1.5 font-mono text-[10px] text-(--ct-amber)">
                <MessageSquare className="h-3 w-3" strokeWidth={1.5} />
                苏格拉底追问
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-(--ct-text)">
                “如果边权出现负数，为什么「出队即最优」会失效？”
              </p>
            </div>

            <div className="min-w-0 rounded-xl border border-(--ct-border-strong) bg-(--ct-surface) p-3 shadow-xl shadow-black/10 sm:mt-5">
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-(--ct-teal)">
                <span className="flex items-center gap-1.5">
                  <Network className="h-3 w-3" strokeWidth={1.5} />
                  记忆节点
                </span>
                <span>FSRS</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-(--ct-text)">边松弛不变量</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <span className="rounded border border-(--ct-border) bg-(--ct-surface-2) px-1.5 py-0.5 font-mono text-[10px] text-(--ct-text-2)">
                      证据链 · 2 条
                    </span>
                    <span className="rounded border border-(--ct-border) bg-(--ct-surface-2) px-1.5 py-0.5 font-mono text-[10px] text-(--ct-text-2)">
                      前置 · 优先队列
                    </span>
                  </div>
                </div>
                <svg viewBox="0 0 64 32" className="h-8 w-16 shrink-0">
                  <path
                    d="M10 16H30M34 16H54M32 16V8M32 16V24"
                    stroke="var(--ct-border-strong)"
                    strokeWidth={1.25}
                  />
                  <circle cx="10" cy="16" r="3.5" fill="var(--ct-teal)" />
                  <circle cx="32" cy="8" r="3" fill="var(--ct-text-3)" />
                  <circle cx="32" cy="24" r="3" fill="var(--ct-text-3)" />
                  <circle cx="54" cy="16" r="3.5" fill="var(--ct-accent-ink)" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
