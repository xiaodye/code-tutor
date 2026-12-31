/** 内置跨学科免 Key 交互课件：复利增长与 72 法则动态图表实验（金融与经济学） */
export const COMPOUND_INTEREST_LAB_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: var(--ct-bg);
      color: var(--ct-text);
      font-family: Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
      font-size: 13px;
    }
    .panel {
      border: 1px solid var(--ct-border);
      background: var(--ct-surface);
      border-radius: 12px;
      padding: 14px;
      margin-bottom: 12px;
    }
    .row { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
    .control { flex: 1; min-width: 150px; }
    .label { display: flex; justify-content: space-between; color: var(--ct-text-2); margin-bottom: 6px; font-size: 12px; }
    input[type="range"] { width: 100%; accent-color: var(--ct-accent); }
    .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 12px; }
    .metric { border: 1px solid var(--ct-border); background: var(--ct-surface); border-radius: 10px; padding: 10px 12px; }
    .metric .k { font-size: 11px; color: var(--ct-text-3); }
    .metric .v { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 18px; font-weight: 600; margin-top: 4px; color: var(--ct-text); }
    .metric .v.accent { color: var(--ct-accent-ink); }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
    button {
      border: 1px solid var(--ct-border);
      background: var(--ct-surface-2);
      color: var(--ct-text);
      border-radius: 8px;
      padding: 6px 12px;
      font-size: 12px;
      cursor: pointer;
    }
    button:hover { border-color: var(--ct-accent); }
    .chart-wrap { position: relative; height: 240px; }
    canvas { width: 100%; height: 100%; }
  </style>
</head>
<body>
  <div class="metrics">
    <div class="metric">
      <div class="k">复利终值 FV</div>
      <div class="v accent" id="m-compound">--</div>
    </div>
    <div class="metric">
      <div class="k">单利终值</div>
      <div class="v" id="m-simple">--</div>
    </div>
    <div class="metric">
      <div class="k">72 法则翻倍年限</div>
      <div class="v" id="m-rule72">--</div>
    </div>
  </div>

  <div class="panel">
    <div class="row">
      <div class="control">
        <div class="label"><span>年化利率 r</span><strong id="val-rate">8%</strong></div>
        <input id="slider-rate" type="range" min="1" max="20" step="0.5" value="8" />
      </div>
      <div class="control">
        <div class="label"><span>通胀率 π</span><strong id="val-inflation">2%</strong></div>
        <input id="slider-inflation" type="range" min="0" max="10" step="0.5" value="2" />
      </div>
      <div class="control">
        <div class="label"><span>投资年限 t</span><strong id="val-years">20 年</strong></div>
        <input id="slider-years" type="range" min="5" max="40" step="1" value="20" />
      </div>
    </div>
    <div class="actions">
      <button id="btn-stuck" type="button">这里卡住了</button>
      <button id="btn-reset" type="button">重置默认参数</button>
    </div>
  </div>

  <div class="panel">
    <div class="chart-wrap">
      <canvas id="growth-chart"></canvas>
    </div>
  </div>

  <script>
    const rateEl = document.getElementById('slider-rate');
    const inflEl = document.getElementById('slider-inflation');
    const yearsEl = document.getElementById('slider-years');
    const valRate = document.getElementById('val-rate');
    const valInfl = document.getElementById('val-inflation');
    const valYears = document.getElementById('val-years');
    const mCompound = document.getElementById('m-compound');
    const mSimple = document.getElementById('m-simple');
    const mRule72 = document.getElementById('m-rule72');
    const canvas = document.getElementById('growth-chart');
    let chart = null;

    function fmt(n) {
      return '¥' + Math.round(n).toLocaleString('zh-CN');
    }

    function computeSeries(r, infl, years) {
      const principal = 10000;
      const labels = [];
      const compound = [];
      const realCompound = [];
      const simple = [];
      const realRate = (1 + r) / (1 + infl) - 1;
      for (let t = 0; t <= years; t++) {
        labels.push(t + '年');
        compound.push(Math.round(principal * Math.pow(1 + r, t)));
        realCompound.push(Math.round(principal * Math.pow(1 + realRate, t)));
        simple.push(Math.round(principal * (1 + r * t)));
      }
      return { labels, compound, realCompound, simple };
    }

    function render(reason) {
      const rPct = Number(rateEl.value);
      const iPct = Number(inflEl.value);
      const years = Number(yearsEl.value);
      valRate.textContent = rPct.toFixed(1).replace(/\\.0$/, '') + '%';
      valInfl.textContent = iPct.toFixed(1).replace(/\\.0$/, '') + '%';
      valYears.textContent = years + ' 年';

      const series = computeSeries(rPct / 100, iPct / 100, years);
      const fvCompound = series.compound[years];
      const fvSimple = series.simple[years];
      const doubleYears = (72 / rPct).toFixed(1);

      mCompound.textContent = fmt(fvCompound);
      mSimple.textContent = fmt(fvSimple);
      mRule72.textContent = doubleYears + ' 年';

      const styles = getComputedStyle(document.body);
      const accent = styles.getPropertyValue('--ct-accent').trim() || '#3b66df';
      const teal = styles.getPropertyValue('--ct-teal').trim() || '#38a89d';
      const text2 = styles.getPropertyValue('--ct-text-2').trim() || '#a1a1a9';
      const border = styles.getPropertyValue('--ct-border').trim() || 'rgba(255,255,255,0.1)';

      if (window.Chart) {
        if (chart) chart.destroy();
        chart = new window.Chart(canvas.getContext('2d'), {
          type: 'line',
          data: {
            labels: series.labels,
            datasets: [
              { label: '名义复利', data: series.compound, borderColor: accent, backgroundColor: 'transparent', tension: 0.25 },
              { label: '扣除通胀实际复利', data: series.realCompound, borderColor: teal, backgroundColor: 'transparent', tension: 0.25, borderDash: [4, 4] },
              { label: '单利基线', data: series.simple, borderColor: text2, backgroundColor: 'transparent', tension: 0.1 }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: { legend: { labels: { color: text2 } } },
            scales: {
              x: { ticks: { color: text2 }, grid: { color: border } },
              y: { ticks: { color: text2 }, grid: { color: border } }
            }
          }
        });
      }

      if (reason) {
        window.TutorBridge?.syncState({ ratePct: rPct, inflationPct: iPct, years, fvCompound, fvSimple, doubleYears }, reason);
      }
    }

    rateEl.addEventListener('input', () => render('change_rate'));
    inflEl.addEventListener('input', () => render('change_inflation'));
    yearsEl.addEventListener('input', () => render('change_years'));
    document.getElementById('btn-reset').addEventListener('click', () => {
      rateEl.value = '8';
      inflEl.value = '2';
      yearsEl.value = '20';
      render('reset');
    });
    document.getElementById('btn-stuck').addEventListener('click', () => {
      window.TutorBridge?.emitMilestone('stuck', '在复利与 72 法则实验中请求解释实际利率与通胀折现', {
        ratePct: Number(rateEl.value),
        inflationPct: Number(inflEl.value),
        years: Number(yearsEl.value)
      });
    });

    window.addEventListener('theme-change', () => render());
    render('init');
  </script>
</body>
</html>`;
