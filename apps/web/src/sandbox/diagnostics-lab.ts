export const SANDBOX_DIAGNOSTICS_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  body {
    padding: 16px;
    font-size: 13px;
    line-height: 1.5;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 12px;
  }
  .card {
    background: var(--ct-surface);
    border: 1px solid var(--ct-border);
    border-radius: 10px;
    padding: 12px;
  }
  .card h2 {
    margin: 0 0 8px 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--ct-text);
  }
  .meta {
    font-size: 11.5px;
    color: var(--ct-text-2);
    margin-bottom: 8px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  button {
    cursor: pointer;
    border: 1px solid var(--ct-border-strong);
    background: var(--ct-surface-2);
    color: var(--ct-text);
    border-radius: 7px;
    padding: 6px 10px;
    font-size: 12px;
    font-weight: 500;
  }
  button.primary {
    background: var(--ct-accent);
    border-color: var(--ct-accent);
    color: #fff;
  }
  button.amber {
    background: var(--ct-amber-soft);
    border-color: var(--ct-amber);
    color: var(--ct-amber);
  }
  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-family: ui-monospace, monospace;
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    color: var(--ct-text-2);
  }
  #chart-wrap {
    height: 150px;
    position: relative;
  }
</style>
</head>
<body>
  <div class="row" style="justify-content: space-between; margin-bottom: 12px;">
    <div>
      <strong style="font-size: 14px;">安全沙箱 &amp; window.TutorBridge 验证台</strong>
      <div class="meta" style="margin: 2px 0 0 0;">验证零 CDN 离线渲染（KaTeX / Mermaid / Chart.js）、主题继承与双通道通信</div>
    </div>
    <div class="row">
      <span class="badge" id="theme-badge">theme: dark</span>
      <span class="badge" id="isolation-badge">isolation: checking...</span>
    </div>
  </div>

  <div class="grid">
    <section class="card">
      <h2>1. KaTeX 离线公式渲染</h2>
      <div class="meta">边松弛方程：</div>
      <div id="katex-output"></div>
    </section>

    <section class="card">
      <h2>2. Mermaid 离线流程图</h2>
      <div id="mermaid-output"></div>
    </section>

    <section class="card">
      <h2>3. Chart.js 离线图表</h2>
      <div id="chart-wrap">
        <canvas id="chart-canvas"></canvas>
      </div>
    </section>

    <section class="card">
      <h2>4. TutorBridge 双通道测试</h2>
      <div class="meta">高频调参静默防抖同步；里程碑事件主动唤醒私教点拨。</div>
      <div class="row" style="margin-bottom: 8px;">
        <label for="param-slider">参数值：<strong id="slider-val">10</strong></label>
        <input id="param-slider" type="range" min="1" max="100" value="10" />
      </div>
      <div class="row">
        <button id="btn-burst-sync">高频触发 20 次 syncState</button>
        <button id="btn-milestone-stuck" class="amber">这里卡住了 (emitMilestone)</button>
        <button id="btn-milestone-complete" class="primary">完成实验 (emitMilestone)</button>
      </div>
    </section>
  </div>

  <script>
    (function () {
      var themeBadge = document.getElementById('theme-badge');
      var isolationBadge = document.getElementById('isolation-badge');
      var slider = document.getElementById('param-slider');
      var sliderVal = document.getElementById('slider-val');

      function updateThemeBadge(t) {
        themeBadge.textContent = 'theme: ' + t;
      }
      updateThemeBadge(window.TutorBridge.getTheme());
      window.TutorBridge.onThemeChange(updateThemeBadge);

      // Verify strict sandbox isolation (opaque origin blocks parent DOM & storage)
      var parentBlocked = false;
      var storageBlocked = false;
      try {
        void window.parent.document.title;
      } catch (_) {
        parentBlocked = true;
      }
      try {
        void window.localStorage.getItem('warm-tutor.theme');
      } catch (_) {
        storageBlocked = true;
      }
      isolationBadge.textContent =
        parentBlocked && storageBlocked ? 'isolation: strict' : 'isolation: weak';

      // 1. Offline KaTeX
      window.TutorBridge.renderMath(
        document.getElementById('katex-output'),
        'd[v] = \\\\min\\\\bigl(d[v],\\\\; d[u] + w(u, v)\\\\bigr)',
        { displayMode: true }
      );

      // 2. Offline Mermaid
      if (window.mermaid) {
        window.mermaid.initialize({ startOnLoad: false, theme: 'neutral' });
        window.mermaid
          .render(
            'bridge-flow-svg',
            'graph LR; A[syncState] --> B[Debounced Snapshot]; C[emitMilestone] --> D[Tutor Guidance]'
          )
          .then(function (result) {
            document.getElementById('mermaid-output').innerHTML = result.svg;
          });
      }

      // 3. Offline Chart.js
      if (window.Chart) {
        var ctx = document.getElementById('chart-canvas').getContext('2d');
        new window.Chart(ctx, {
          type: 'bar',
          data: {
            labels: ['BFS', 'Dijkstra', 'A*'],
            datasets: [
              {
                label: '探索节点数',
                data: [64, 48, 19],
                backgroundColor: ['#64748b', '#3b82f6', '#14b8a6'],
                borderRadius: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: { legend: { display: false } },
          },
        });
      }

      // 4. Bridge channel controls
      slider.addEventListener('input', function () {
        var val = Number(slider.value);
        sliderVal.textContent = String(val);
        window.TutorBridge.syncState({ param: val, source: 'slider' }, 'slider_input');
      });

      document.getElementById('btn-burst-sync').addEventListener('click', function () {
        for (var i = 1; i <= 20; i++) {
          slider.value = String(i * 5);
          sliderVal.textContent = String(i * 5);
          window.TutorBridge.syncState({ burstStep: i, param: i * 5 }, 'burst_sync_' + i);
        }
      });

      document.getElementById('btn-milestone-stuck').addEventListener('click', function () {
        window.TutorBridge.emitMilestone(
          'stuck',
          '学习者在参数 ' + slider.value + ' 处点击了「这里卡住了」求助按钮',
          { param: Number(slider.value) }
        );
      });

      document.getElementById('btn-milestone-complete').addEventListener('click', function () {
        window.TutorBridge.emitMilestone(
          'lab_complete',
          '学习者完成了沙箱双向通信实验验证',
          { param: Number(slider.value), completed: true }
        );
      });
    })();
  </script>
</body>
</html>`;
