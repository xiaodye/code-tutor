/**
 * 免 API Key 精品交互课件 #1：Dijkstra / A* 寻路步进实验
 * 零外部 CDN 依赖，自动继承宿主明暗 CSS 变量，通过 window.TutorBridge 实现静默状态同步与里程碑点拨。
 */
export const DIJKSTRA_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  body {
    padding: 16px;
    font-size: 13px;
    line-height: 1.5;
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100vh;
    overflow: hidden;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    background: var(--ct-surface);
    border: 1px solid var(--ct-border);
    border-radius: 12px;
    flex-shrink: 0;
  }

  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .seg {
    display: inline-flex;
    background: var(--ct-bg);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    padding: 2px;
    gap: 2px;
  }

  button {
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    color: var(--ct-text);
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    height: 32px;
    padding: 0 12px;
    cursor: pointer;
    transition: background-color 150ms var(--ct-ease), border-color 150ms var(--ct-ease), color 150ms var(--ct-ease), opacity 150ms var(--ct-ease);
    white-space: nowrap;
  }
  button:hover:not(:disabled) {
    background: var(--ct-surface-3);
    border-color: var(--ct-border-strong);
  }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  button.seg-btn { border: 1px solid transparent; background: transparent; color: var(--ct-text-2); height: 28px; padding: 0 10px; border-radius: 6px; }
  button.seg-btn.active { background: var(--ct-surface-2); border-color: var(--ct-border); color: var(--ct-text); }
  button.primary { background: var(--ct-accent); border-color: var(--ct-accent); color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12); }
  button.primary:hover:not(:disabled) { background: var(--ct-accent-hover); border-color: var(--ct-accent-hover); }
  button.amber { background: var(--ct-surface-2); border-color: var(--ct-border); color: var(--ct-amber); }
  button.amber:hover:not(:disabled) { background: var(--ct-amber-soft); border-color: var(--ct-amber); }

  .workspace {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1.6fr) minmax(240px, 0.85fr);
    gap: 12px;
  }

  @media (max-width: 720px) {
    body { height: auto; overflow: auto; }
    .workspace { grid-template-columns: 1fr; }
  }

  .panel {
    background: var(--ct-surface);
    border: 1px solid var(--ct-border);
    border-radius: 12px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }

  .panel-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 12px;
    flex-shrink: 0;
  }

  .panel-title {
    font-size: 13px;
    font-weight: 500;
    color: var(--ct-text);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    font-size: 12px;
    color: var(--ct-text-2);
  }
  .legend-item { display: inline-flex; align-items: center; gap: 6px; }
  .swatch { width: 8px; height: 8px; border-radius: 2px; display: inline-block; }

  .grid-wrap {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: auto;
    padding: 4px 0;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(14, minmax(0, 1fr));
    gap: 4px;
    width: min(100%, 680px, calc((100vh - 220px) * 14 / 9));
    max-height: 100%;
    aspect-ratio: 14 / 9;
    user-select: none;
    touch-action: none;
  }

  .cell {
    border-radius: 6px;
    border: 1px solid var(--ct-canvas-grid);
    background: var(--ct-canvas-bg);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    color: var(--ct-text-3);
    cursor: pointer;
    position: relative;
    transition: background-color 120ms var(--ct-ease), border-color 120ms var(--ct-ease), transform 100ms var(--ct-ease);
  }
  .cell:hover { border-color: var(--ct-accent-ink); }
  .cell.wall { background: var(--ct-canvas-wall); border-color: transparent; }
  .cell.visited { background: var(--ct-accent-soft); border-color: rgba(79, 124, 255, 0.28); color: var(--ct-text-2); }
  .cell.frontier { background: var(--ct-teal-soft); border-color: var(--ct-teal); color: var(--ct-teal); font-weight: 500; }
  .cell.current { background: var(--ct-amber-soft); border-color: var(--ct-amber); color: var(--ct-amber); font-weight: 600; transform: scale(1.03); }
  .cell.path { background: var(--ct-green-soft); border-color: var(--ct-green); color: var(--ct-green); font-weight: 600; }
  .cell.start { background: var(--ct-accent); border-color: var(--ct-accent); color: #fff; font-weight: 600; cursor: grab; }
  .cell.end { background: var(--ct-green); border-color: var(--ct-green); color: #fff; font-weight: 600; cursor: grab; }

  .metrics {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    margin-top: 12px;
    flex-shrink: 0;
  }
  .metric {
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    padding: 8px 12px;
  }
  .metric-label { font-size: 12px; color: var(--ct-text-3); }
  .metric-val { margin-top: 4px; font-family: ui-monospace, monospace; font-variant-numeric: tabular-nums; font-size: 18px; line-height: 1.15; font-weight: 500; color: var(--ct-text); }

  .formula-box {
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    padding: 8px 12px;
    margin-bottom: 12px;
    font-size: 12px;
    flex-shrink: 0;
  }

  .pq-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow-y: auto;
    max-height: 160px;
    margin-bottom: 12px;
    flex-shrink: 0;
  }

  .pq-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    font-family: ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
  }
  .pq-item.top {
    border-color: var(--ct-teal);
    background: var(--ct-teal-soft);
    color: var(--ct-text);
  }

  .log-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-family: ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    color: var(--ct-text-2);
  }
  .log-entry {
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--ct-surface-2);
    border-left: 2px solid var(--ct-accent);
  }
  .log-entry.relaxed { border-left-color: var(--ct-green); }

  .speed-wrap {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--ct-text-2);
  }
  input[type='range'] { width: 72px; accent-color: var(--ct-accent); }
</style>
</head>
<body>
  <div class="toolbar">
    <div class="group">
      <div class="seg" role="group" aria-label="算法切换">
        <button id="algo-dijkstra" class="seg-btn active" data-algo="dijkstra">Dijkstra</button>
        <button id="algo-astar" class="seg-btn" data-algo="astar">A* (Manhattan)</button>
      </div>
      <div class="seg" role="group" aria-label="编辑模式">
        <button id="tool-wall" class="seg-btn active" data-tool="wall">画/擦障碍</button>
        <button id="tool-start" class="seg-btn" data-tool="start">移起点 S</button>
        <button id="tool-end" class="seg-btn" data-tool="end">移终点 G</button>
      </div>
    </div>

    <div class="group">
      <button id="btn-step" class="primary">单步推演</button>
      <button id="btn-play">自动播放</button>
      <button id="btn-reset">重置探索</button>
      <button id="btn-clear-walls">清空障碍</button>
      <label class="speed-wrap">
        速度 <input id="speed-slider" type="range" min="1" max="10" value="6" />
        <span id="speed-val">6x</span>
      </label>
      <button id="btn-stuck" class="amber">这里卡住了</button>
    </div>
  </div>

  <div class="workspace">
    <section class="panel">
      <div class="panel-header">
        <span class="panel-title">14 × 9 加权网格</span>
        <div class="legend">
          <span class="legend-item"><span class="swatch" style="background:var(--ct-accent)"></span>起点 S</span>
          <span class="legend-item"><span class="swatch" style="background:var(--ct-green)"></span>终点 G</span>
          <span class="legend-item"><span class="swatch" style="background:var(--ct-teal)"></span>优先队列</span>
          <span class="legend-item"><span class="swatch" style="background:var(--ct-accent-soft);border:1px solid var(--ct-accent)"></span>已扩展</span>
          <span class="legend-item"><span class="swatch" style="background:var(--ct-canvas-wall)"></span>障碍</span>
        </div>
      </div>

      <div class="grid-wrap">
        <div id="grid" class="grid" aria-label="寻路实验网格"></div>
      </div>

      <div class="metrics">
        <div class="metric">
          <div class="metric-label">推演步数</div>
          <div class="metric-val" id="m-steps">0</div>
        </div>
        <div class="metric">
          <div class="metric-label">已扩展节点</div>
          <div class="metric-val" id="m-visited">0</div>
        </div>
        <div class="metric">
          <div class="metric-label">优先队列大小</div>
          <div class="metric-val" id="m-frontier">1</div>
        </div>
        <div class="metric">
          <div class="metric-label">状态 / 最短路</div>
          <div class="metric-val" id="m-status">就绪</div>
        </div>
      </div>
    </section>

    <aside class="panel">
      <div class="panel-header" style="margin-bottom: 6px;">
        <span class="panel-title">优先队列（Open Set · Top 6）</span>
      </div>
      <div class="formula-box" id="formula-box"></div>
      <div class="pq-list" id="pq-list"></div>

      <div class="panel-header" style="margin-bottom: 6px;">
        <span class="panel-title">边松弛日志（Edge Relaxation）</span>
      </div>
      <div class="log-list" id="log-list"></div>
    </aside>
  </div>

  <script>
    (function () {
      var COLS = 14;
      var ROWS = 9;
      var DEFAULT_WALLS = ['6,1', '6,2', '6,3', '6,4', '6,5', '6,6', '5,6', '4,6', '8,3'];

      var state = {
        algo: 'dijkstra',
        tool: 'wall',
        start: [1, 4],
        end: [12, 4],
        walls: new Set(DEFAULT_WALLS),
        visited: new Set(),
        frontier: new Set(['1,4']),
        cameFrom: {},
        gScore: { '1,4': 0 },
        current: null,
        path: [],
        steps: 0,
        status: 'ready',
        speed: 6,
        playing: false,
        logs: ['等待开始：点击「单步推演」或「自动播放」观察节点出队与边松弛。'],
      };

      var playTimer = null;
      var pointerMode = null; // 'add-wall' | 'remove-wall' | 'drag-start' | 'drag-end'

      var gridEl = document.getElementById('grid');
      var pqListEl = document.getElementById('pq-list');
      var logListEl = document.getElementById('log-list');
      var formulaBoxEl = document.getElementById('formula-box');
      var btnPlay = document.getElementById('btn-play');
      var speedSlider = document.getElementById('speed-slider');
      var speedVal = document.getElementById('speed-val');

      function keyOf(x, y) { return x + ',' + y; }
      function parseKey(k) { var p = k.split(','); return [Number(p[0]), Number(p[1])]; }
      function heuristic(x, y) {
        if (state.algo !== 'astar') return 0;
        return Math.abs(x - state.end[0]) + Math.abs(y - state.end[1]);
      }

      function renderFormula() {
        var tex =
          state.algo === 'astar'
            ? 'f(n) = g(n) + h(n), \\\\; h(n) = |x-x_g| + |y-y_g|'
            : 'f(n) = g(n), \\\\; d[v] = \\\\min(d[v],\\\\; d[u] + 1)';
        if (!window.TutorBridge.renderMath(formulaBoxEl, tex, { displayMode: false })) {
          formulaBoxEl.textContent =
            state.algo === 'astar' ? 'f(n) = g(n) + |x - xg| + |y - yg|' : 'f(n) = g(n)';
        }
      }

      function buildSnapshot() {
        return {
          demo: 'dijkstra',
          algorithm: state.algo,
          steps: state.steps,
          visitedCount: state.visited.size,
          openSetSize: state.frontier.size,
          wallsCount: state.walls.size,
          pathLength: state.path.length > 0 ? state.path.length - 1 : null,
          start: state.start,
          end: state.end,
          status: state.status,
        };
      }

      function sync(reason) {
        window.TutorBridge.syncState(buildSnapshot(), reason);
      }

      function stopPlay() {
        if (playTimer !== null) {
          clearInterval(playTimer);
          playTimer = null;
        }
        state.playing = false;
        btnPlay.textContent = '自动播放';
      }

      function startPlay() {
        stopPlay();
        state.playing = true;
        btnPlay.textContent = '暂停播放';
        var intervalMs = Math.max(25, Math.round(320 / state.speed));
        playTimer = setInterval(stepOnce, intervalMs);
      }

      function resetSearch(reason) {
        stopPlay();
        var sk = keyOf(state.start[0], state.start[1]);
        state.visited = new Set();
        state.frontier = new Set([sk]);
        state.cameFrom = {};
        state.gScore = {};
        state.gScore[sk] = 0;
        state.current = null;
        state.path = [];
        state.steps = 0;
        state.status = 'ready';
        state.logs = ['已重置探索状态：起点 (' + state.start[0] + ',' + state.start[1] + ') g=0 入队。'];
        render();
        sync(reason || 'search_reset');
      }

      function getSortedFrontier() {
        var entries = [];
        state.frontier.forEach(function (k) {
          var pos = parseKey(k);
          var g = state.gScore[k];
          var h = heuristic(pos[0], pos[1]);
          entries.push({ key: k, x: pos[0], y: pos[1], g: g, h: h, f: g + h });
        });
        entries.sort(function (a, b) {
          if (a.f !== b.f) return a.f - b.f;
          return a.h - b.h;
        });
        return entries;
      }

      function stepOnce() {
        if (state.status === 'found' || state.status === 'blocked') {
          stopPlay();
          return;
        }

        var sorted = getSortedFrontier();
        if (sorted.length === 0) {
          state.status = 'blocked';
          stopPlay();
          state.logs.unshift('队列为空：起点无法到达终点（被障碍物完全隔断）。');
          render();
          sync('path_blocked');
          window.TutorBridge.emitMilestone(
            'checkpoint',
            '算法在步进 ' + state.steps + ' 次后优先队列为空，起点到终点被 ' + state.walls.size + ' 格障碍物完全阻断。',
            buildSnapshot()
          );
          return;
        }

        var best = sorted[0];
        state.frontier.delete(best.key);
        state.visited.add(best.key);
        state.current = best.key;
        state.steps += 1;
        state.status = 'running';

        var endKey = keyOf(state.end[0], state.end[1]);
        if (best.key === endKey) {
          var path = [];
          var cur = endKey;
          while (cur) {
            path.unshift(cur);
            cur = state.cameFrom[cur];
          }
          state.path = path;
          state.status = 'found';
          stopPlay();
          state.logs.unshift(
            '命中终点 (' + best.x + ',' + best.y + ')，最短路径长度 ' + (path.length - 1) + '，共扩展 ' + state.visited.size + ' 个节点。'
          );
          render();
          sync('path_found');
          window.TutorBridge.emitMilestone(
            'lab_complete',
            (state.algo === 'astar' ? 'A*' : 'Dijkstra') +
              ' 找到最短路径：长度 ' + (path.length - 1) + '，共扩展 ' + state.visited.size + ' 个节点。',
            buildSnapshot()
          );
          return;
        }

        var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        var relaxedCount = 0;
        for (var i = 0; i < dirs.length; i++) {
          var nx = best.x + dirs[i][0];
          var ny = best.y + dirs[i][1];
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          var nk = keyOf(nx, ny);
          if (state.walls.has(nk) || state.visited.has(nk)) continue;

          var tentativeG = best.g + 1;
          var prevG = state.gScore[nk];
          if (prevG === undefined || tentativeG < prevG) {
            state.gScore[nk] = tentativeG;
            state.cameFrom[nk] = best.key;
            state.frontier.add(nk);
            relaxedCount += 1;
            state.logs.unshift(
              '松弛 (' + best.x + ',' + best.y + ') → (' + nx + ',' + ny + '): g ' +
                (prevG === undefined ? '∞' : prevG) + ' → ' + tentativeG +
                (state.algo === 'astar' ? ', f=' + (tentativeG + heuristic(nx, ny)) : '')
            );
          }
        }

        if (relaxedCount === 0) {
          state.logs.unshift('弹出 (' + best.x + ',' + best.y + ') g=' + best.g + '，无更优邻接边可松弛。');
        }
        if (state.logs.length > 24) {
          state.logs = state.logs.slice(0, 24);
        }

        render();
        sync('step_' + state.steps);
      }

      function applyCellInteraction(x, y) {
        var k = keyOf(x, y);
        var sk = keyOf(state.start[0], state.start[1]);
        var ek = keyOf(state.end[0], state.end[1]);

        if (pointerMode === 'drag-start') {
          if (k === sk || k === ek || state.walls.has(k)) return;
          state.start = [x, y];
          resetSearch('move_start');
          return;
        }
        if (pointerMode === 'drag-end') {
          if (k === ek || k === sk || state.walls.has(k)) return;
          state.end = [x, y];
          resetSearch('move_end');
          return;
        }
        if (k === sk || k === ek) return;
        if (pointerMode === 'add-wall') {
          if (!state.walls.has(k)) {
            state.walls.add(k);
            resetSearch('draw_wall');
          }
        } else if (pointerMode === 'remove-wall') {
          if (state.walls.has(k)) {
            state.walls.delete(k);
            resetSearch('erase_wall');
          }
        }
      }

      function render() {
        var sk = keyOf(state.start[0], state.start[1]);
        var ek = keyOf(state.end[0], state.end[1]);
        var pathSet = new Set(state.path);

        gridEl.innerHTML = '';
        for (var y = 0; y < ROWS; y++) {
          for (var x = 0; x < COLS; x++) {
            var k = keyOf(x, y);
            var cell = document.createElement('div');
            cell.className = 'cell';
            cell.dataset.x = String(x);
            cell.dataset.y = String(y);
            cell.dataset.key = k;

            if (k === sk) {
              cell.classList.add('start');
              cell.textContent = 'S';
            } else if (k === ek) {
              cell.classList.add('end');
              cell.textContent = 'G';
            } else if (state.walls.has(k)) {
              cell.classList.add('wall');
            } else if (pathSet.has(k)) {
              cell.classList.add('path');
              cell.textContent = String(state.gScore[k] ?? '');
            } else if (state.current === k) {
              cell.classList.add('current');
              cell.textContent = String(state.gScore[k] ?? '');
            } else if (state.frontier.has(k)) {
              cell.classList.add('frontier');
              var fVal = state.gScore[k] + heuristic(x, y);
              cell.textContent = String(fVal);
            } else if (state.visited.has(k)) {
              cell.classList.add('visited');
              cell.textContent = String(state.gScore[k] ?? '');
            }

            gridEl.appendChild(cell);
          }
        }

        document.getElementById('m-steps').textContent = String(state.steps);
        document.getElementById('m-visited').textContent = String(state.visited.size);
        document.getElementById('m-frontier').textContent = String(state.frontier.size);
        var statusMap = {
          ready: '就绪',
          running: '搜索中',
          found: '长度 ' + (state.path.length - 1),
          blocked: '无路径',
        };
        document.getElementById('m-status').textContent = statusMap[state.status] || state.status;

        var sorted = getSortedFrontier().slice(0, 6);
        pqListEl.innerHTML = '';
        if (sorted.length === 0) {
          var empty = document.createElement('div');
          empty.className = 'pq-item';
          empty.textContent = '优先队列为空';
          pqListEl.appendChild(empty);
        } else {
          sorted.forEach(function (entry, idx) {
            var row = document.createElement('div');
            row.className = 'pq-item' + (idx === 0 ? ' top' : '');
            var label = document.createElement('span');
            label.textContent = (idx === 0 ? 'TOP ' : '#' + (idx + 1) + ' ') + '(' + entry.x + ',' + entry.y + ')';
            var score = document.createElement('span');
            score.textContent =
              state.algo === 'astar'
                ? 'f=' + entry.f + ' (g=' + entry.g + '+h=' + entry.h + ')'
                : 'g=' + entry.g;
            row.appendChild(label);
            row.appendChild(score);
            pqListEl.appendChild(row);
          });
        }

        logListEl.innerHTML = '';
        state.logs.slice(0, 10).forEach(function (entry) {
          var div = document.createElement('div');
          div.className = 'log-entry' + (entry.indexOf('松弛') === 0 ? ' relaxed' : '');
          div.textContent = entry;
          logListEl.appendChild(div);
        });
      }

      gridEl.addEventListener('pointerdown', function (e) {
        var target = e.target.closest('.cell');
        if (!target) return;
        var x = Number(target.dataset.x);
        var y = Number(target.dataset.y);
        var k = keyOf(x, y);
        var sk = keyOf(state.start[0], state.start[1]);
        var ek = keyOf(state.end[0], state.end[1]);

        if (k === sk || state.tool === 'start') {
          pointerMode = 'drag-start';
        } else if (k === ek || state.tool === 'end') {
          pointerMode = 'drag-end';
        } else {
          pointerMode = state.walls.has(k) ? 'remove-wall' : 'add-wall';
        }
        applyCellInteraction(x, y);
      });

      gridEl.addEventListener('pointermove', function (e) {
        if (!pointerMode) return;
        var el = document.elementFromPoint(e.clientX, e.clientY);
        var target = el && el.closest ? el.closest('.cell') : null;
        if (!target) return;
        applyCellInteraction(Number(target.dataset.x), Number(target.dataset.y));
      });

      window.addEventListener('pointerup', function () {
        pointerMode = null;
      });

      document.querySelectorAll('[data-algo]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.algo = btn.dataset.algo;
          document.querySelectorAll('[data-algo]').forEach(function (b) {
            b.classList.toggle('active', b === btn);
          });
          renderFormula();
          resetSearch('switch_algo_' + state.algo);
        });
      });

      document.querySelectorAll('[data-tool]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.tool = btn.dataset.tool;
          document.querySelectorAll('[data-tool]').forEach(function (b) {
            b.classList.toggle('active', b === btn);
          });
        });
      });

      document.getElementById('btn-step').addEventListener('click', stepOnce);

      btnPlay.addEventListener('click', function () {
        if (state.playing) {
          stopPlay();
          return;
        }
        if (state.status === 'found' || state.status === 'blocked') {
          resetSearch('replay');
        }
        startPlay();
      });

      document.getElementById('btn-reset').addEventListener('click', function () {
        resetSearch('manual_reset');
      });

      document.getElementById('btn-clear-walls').addEventListener('click', function () {
        state.walls = new Set();
        resetSearch('clear_walls');
      });

      speedSlider.addEventListener('input', function () {
        state.speed = Number(speedSlider.value);
        speedVal.textContent = state.speed + 'x';
        if (state.playing) {
          startPlay();
        }
        sync('speed_change');
      });

      document.getElementById('btn-stuck').addEventListener('click', function () {
        window.TutorBridge.emitMilestone(
          'stuck',
          '在 ' + (state.algo === 'astar' ? 'A*' : 'Dijkstra') +
            ' 寻路第 ' + state.steps + ' 步（已扩展 ' + state.visited.size +
            ' 节点，队列 ' + state.frontier.size + ' 节点）时感到困惑，请求点拨。',
          buildSnapshot()
        );
      });

      renderFormula();
      render();
      sync('demo_init');
    })();
  </script>
</body>
</html>`;
