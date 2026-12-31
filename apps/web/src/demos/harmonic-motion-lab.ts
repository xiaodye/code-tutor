/** 内置跨学科免 Key 交互课件：简谐振动与阻尼衰减波形模拟器（自然科学与物理） */
export const HARMONIC_MOTION_LAB_HTML = `<!doctype html>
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
    .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 12px; }
    .metric { border: 1px solid var(--ct-border); background: var(--ct-surface); border-radius: 10px; padding: 10px 12px; }
    .metric .k { font-size: 11px; color: var(--ct-text-3); }
    .metric .v { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 17px; font-weight: 600; margin-top: 4px; color: var(--ct-text); }
    .panel { border: 1px solid var(--ct-border); background: var(--ct-surface); border-radius: 12px; padding: 14px; margin-bottom: 12px; }
    .row { display: flex; flex-wrap: wrap; gap: 14px; }
    .control { flex: 1; min-width: 150px; }
    .label { display: flex; justify-content: space-between; color: var(--ct-text-2); margin-bottom: 6px; font-size: 12px; }
    input[type="range"] { width: 100%; accent-color: var(--ct-accent); }
    .actions { display: flex; gap: 8px; margin-top: 10px; }
    button {
      border: 1px solid var(--ct-border);
      background: var(--ct-surface-2);
      color: var(--ct-text);
      border-radius: 8px;
      padding: 6px 12px;
      font-size: 12px;
      cursor: pointer;
    }
    canvas { width: 100%; height: 220px; display: block; border-radius: 8px; background: var(--ct-code-bg); border: 1px solid var(--ct-border); }
  </style>
</head>
<body>
  <div class="metrics">
    <div class="metric"><div class="k">阻尼比 ζ = c / (2√km)</div><div class="v" id="m-zeta">--</div></div>
    <div class="metric"><div class="k">振动状态分类</div><div class="v" id="m-regime">--</div></div>
    <div class="metric"><div class="k">固有角频率 ω₀</div><div class="v" id="m-omega">--</div></div>
  </div>

  <div class="panel">
    <div class="row">
      <div class="control">
        <div class="label"><span>弹簧刚度 k (N/m)</span><strong id="val-k">4.0</strong></div>
        <input id="slider-k" type="range" min="1" max="16" step="0.5" value="4" />
      </div>
      <div class="control">
        <div class="label"><span>质量 m (kg)</span><strong id="val-m">1.0</strong></div>
        <input id="slider-m" type="range" min="0.5" max="4" step="0.5" value="1" />
      </div>
      <div class="control">
        <div class="label"><span>阻尼系数 c</span><strong id="val-c">0.8</strong></div>
        <input id="slider-c" type="range" min="0" max="10" step="0.2" value="0.8" />
      </div>
    </div>
    <div class="actions">
      <button id="btn-critical" type="button">一键切换临界阻尼 (ζ=1)</button>
      <button id="btn-stuck" type="button">这里卡住了</button>
    </div>
  </div>

  <div class="panel">
    <canvas id="wave-canvas" width="760" height="220"></canvas>
  </div>

  <script>
    const kEl = document.getElementById('slider-k');
    const mEl = document.getElementById('slider-m');
    const cEl = document.getElementById('slider-c');
    const valK = document.getElementById('val-k');
    const valM = document.getElementById('val-m');
    const valC = document.getElementById('val-c');
    const mZeta = document.getElementById('m-zeta');
    const mRegime = document.getElementById('m-regime');
    const mOmega = document.getElementById('m-omega');
    const canvas = document.getElementById('wave-canvas');
    const ctx = canvas.getContext('2d');

    function simulateAndDraw(reason) {
      const k = Number(kEl.value);
      const m = Number(mEl.value);
      const c = Number(cEl.value);
      const omega0 = Math.sqrt(k / m);
      const zeta = c / (2 * Math.sqrt(k * m));

      valK.textContent = k.toFixed(1);
      valM.textContent = m.toFixed(1);
      valC.textContent = c.toFixed(1);
      mZeta.textContent = zeta.toFixed(2);
      mOmega.textContent = omega0.toFixed(2) + ' rad/s';

      let regime = '欠阻尼振荡';
      if (Math.abs(zeta - 1) < 0.05) regime = '临界阻尼';
      else if (zeta > 1) regime = '过阻尼衰减';
      else if (zeta === 0) regime = '无阻尼简谐';
      mRegime.textContent = regime;

      const styles = getComputedStyle(document.body);
      const accent = styles.getPropertyValue('--ct-accent').trim() || '#3b66df';
      const teal = styles.getPropertyValue('--ct-teal').trim() || '#38a89d';
      const border = styles.getPropertyValue('--ct-border').trim() || 'rgba(255,255,255,0.1)';
      const bg = styles.getPropertyValue('--ct-code-bg').trim() || '#121316';

      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Center axis
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      // Euler integration of x'' + (c/m)x' + (k/m)x = 0
      const dt = 0.02;
      const steps = 600;
      let x = 1.0;
      let v = 0.0;

      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const px = (i / steps) * w;
        const py = h / 2 - x * (h * 0.36);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
        const a = -(c / m) * v - (k / m) * x;
        v += a * dt;
        x += v * dt;
      }
      ctx.stroke();

      // Envelope hint for underdamped case
      if (zeta > 0 && zeta < 1) {
        ctx.strokeStyle = teal;
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = i * dt;
          const env = Math.exp(-zeta * omega0 * t);
          const px = (i / steps) * w;
          const py = h / 2 - env * (h * 0.36);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (reason) {
        window.TutorBridge?.syncState({ k, m, c, zeta: Number(zeta.toFixed(3)), regime }, reason);
      }
    }

    kEl.addEventListener('input', () => simulateAndDraw('change_k'));
    mEl.addEventListener('input', () => simulateAndDraw('change_m'));
    cEl.addEventListener('input', () => simulateAndDraw('change_c'));
    document.getElementById('btn-critical').addEventListener('click', () => {
      const k = Number(kEl.value);
      const m = Number(mEl.value);
      cEl.value = (2 * Math.sqrt(k * m)).toFixed(1);
      simulateAndDraw('set_critical_damping');
    });
    document.getElementById('btn-stuck').addEventListener('click', () => {
      window.TutorBridge?.emitMilestone('stuck', '在阻尼振动实验中请求直观解释欠阻尼、临界阻尼与过阻尼', {
        k: Number(kEl.value),
        m: Number(mEl.value),
        c: Number(cEl.value)
      });
    });

    window.addEventListener('theme-change', () => simulateAndDraw());
    simulateAndDraw('init');
  </script>
</body>
</html>`;
