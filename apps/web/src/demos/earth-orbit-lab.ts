/**
 * 免 API Key 精品交互课件 #6：地球自转、公转与四季成因。
 * 零外部 CDN / 贴图 / 模型依赖，基于沙箱按需离线注入的 window.THREE 程序化渲染，
 * 通过 window.TutorBridge 同步教学参数、触发里程碑点拨并优雅降级 WebGL 环境故障。
 */
export const EARTH_ORBIT_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    overflow: hidden;
    background: var(--ct-canvas-bg);
    color: var(--ct-text);
    font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 12px;
    line-height: 1.5;
  }
  .earth-header {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .earth-title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--ct-text);
    letter-spacing: -0.01em;
  }
  .earth-subtitle {
    margin-top: 2px;
    font-size: 10.5px;
    color: var(--ct-text-3);
  }
  .earth-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .status-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border: 1px solid var(--ct-border);
    border-radius: 999px;
    background: var(--ct-surface-2);
    color: var(--ct-text-2);
    font-size: 10px;
    white-space: nowrap;
  }
  .status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ct-green);
  }
  .earth-main {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 252px;
    gap: 10px;
  }
  #space-viewport {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--ct-border);
    border-radius: 14px;
    background: #050913;
  }
  #earth-canvas {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
  }
  #earth-labels {
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
    overflow: hidden;
  }
  .earth-label {
    display: inline-block;
    padding: 2px 6px;
    border: 1px solid var(--ct-border-strong);
    border-radius: 6px;
    background: var(--ct-surface);
    color: var(--ct-text);
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1.4;
    white-space: nowrap;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
  }
  .earth-label-axis { color: var(--ct-amber); }
  .earth-label-tropic { color: var(--ct-amber); }
  .earth-label-polar { color: var(--ct-teal); }
  .earth-label-equator { color: var(--ct-accent-ink); }
  .earth-label-terminator { color: var(--ct-accent-ink); }
  .earth-label-sun { color: var(--ct-amber); }
  .earth-label-season { color: var(--ct-text-2); font-weight: 500; }
  #earth-fallback {
    position: absolute;
    inset: 0;
    z-index: 10;
    display: none;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(5, 9, 19, 0.86);
  }
  .earth-fallback-card {
    max-width: 360px;
    border: 1px solid var(--ct-border-strong);
    background: var(--ct-surface);
    color: var(--ct-text);
  }
  .earth-fallback-title {
    margin: 0 0 6px 0;
    font-size: 13px;
    font-weight: 600;
  }
  .earth-fallback-text {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.7;
    color: var(--ct-text-2);
  }
  #control-panel {
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 11px;
    border: 1px solid var(--ct-border);
    border-radius: 14px;
    background: var(--ct-surface);
  }
  .panel-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-bottom: 9px;
    border-bottom: 1px solid var(--ct-border);
  }
  .panel-section:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }
  .panel-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    font-weight: 500;
    color: var(--ct-text-2);
  }
  .panel-value {
    color: var(--ct-text);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  input[type="range"] {
    width: 100%;
    height: 18px;
    accent-color: var(--ct-accent);
    cursor: pointer;
  }
  .seg {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  button {
    height: 29px;
    padding: 0 9px;
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    background: var(--ct-surface-2);
    color: var(--ct-text);
    font: inherit;
    font-size: 11px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 150ms var(--ct-ease), border-color 150ms var(--ct-ease), color 150ms var(--ct-ease);
  }
  button:hover:not(:disabled) {
    background: var(--ct-surface-3);
    border-color: var(--ct-border-strong);
  }
  button.active {
    background: var(--ct-accent-soft);
    border-color: var(--ct-accent);
    color: var(--ct-accent-ink);
  }
  button.primary {
    background: var(--ct-accent);
    border-color: var(--ct-accent);
    color: var(--ct-accent-contrast);
  }
  button.primary:hover:not(:disabled) {
    background: var(--ct-accent-hover);
    border-color: var(--ct-accent-hover);
  }
  button.amber {
    background: var(--ct-amber-soft);
    border-color: var(--ct-amber);
    color: var(--ct-amber);
  }
  .readout-grid {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .readout {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 6px 8px;
    border: 1px solid var(--ct-border);
    border-radius: 9px;
    background: var(--ct-surface-2);
  }
  .readout-label {
    font-size: 10px;
    color: var(--ct-text-3);
  }
  .readout-value {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ct-text);
    font-variant-numeric: tabular-nums;
  }
  .hint {
    font-size: 10px;
    line-height: 1.6;
    color: var(--ct-text-3);
  }
  @media (max-width: 760px) {
    body { overflow: auto; }
    .earth-main { grid-template-columns: 1fr; }
    #space-viewport { height: 380px; min-height: 380px; }
    #control-panel { overflow: visible; }
  }
</style>
</head>
<body data-earth-state="booting" data-earth-theme="dark">
  <header class="earth-header">
    <div>
      <h1 class="earth-title">地球自转、公转与四季成因</h1>
      <div class="earth-subtitle">拖动旋转视角、滚轮缩放 · 教学参数变化静默同步，相机拖拽不刷屏</div>
    </div>
    <div class="earth-badges">
      <span class="status-badge"><span class="status-dot"></span><span id="earth-status">初始化中</span></span>
      <span class="status-badge">离线 Three.js · 深空视口</span>
    </div>
  </header>

  <main class="earth-main">
    <section id="space-viewport" aria-label="三维太阳与地球公转视口">
      <div id="earth-fallback" role="alert">
        <div class="ct-card earth-fallback-card">
          <h2 class="earth-fallback-title">3D 视口已降级</h2>
          <p class="earth-fallback-text" id="earth-fallback-message">当前浏览器环境不支持 WebGL，3D 地球实验已降级为静态说明。请启用硬件加速或更换支持 WebGL 的浏览器。</p>
        </div>
      </div>
    </section>

    <aside id="control-panel" aria-label="实验参数控制">
      <section class="panel-section">
        <div class="panel-label"><span>地轴倾角（黄赤交角）</span><strong class="panel-value" id="readout-tilt">23.44°</strong></div>
        <input id="tilt-slider" type="range" min="0" max="45" step="0.01" value="23.44" aria-label="地轴倾角" />
        <div class="hint">0° 观察没有四季的对比；45° 观察极昼极夜范围扩张。</div>
      </section>

      <section class="panel-section">
        <div class="panel-label"><span>公转位置（日期/节气）</span><strong class="panel-value" id="readout-orbit">夏至 · 6月21日</strong></div>
        <input id="orbit-slider" type="range" min="0" max="360" step="1" value="90" aria-label="公转位置" />
        <div class="seg">
          <button id="season-spring" type="button">春分</button>
          <button id="season-summer" type="button" class="active">夏至</button>
          <button id="season-autumn" type="button">秋分</button>
          <button id="season-winter" type="button">冬至</button>
        </div>
      </section>

      <section class="panel-section">
        <div class="panel-label"><span>时间流速</span><strong class="panel-value" id="readout-speed">1.00×</strong></div>
        <input id="speed-slider" type="range" min="0.25" max="4" step="0.25" value="1" aria-label="时间流速" />
        <div class="seg">
          <button id="btn-toggle-rotation" type="button">自转：运行中</button>
          <button id="btn-toggle-orbit" type="button">公转：运行中</button>
        </div>
      </section>

      <section class="panel-section">
        <div class="panel-label"><span>观察视角</span><strong class="panel-value" id="readout-view">全局公转</strong></div>
        <div class="seg">
          <button id="view-global" type="button" class="active">全局公转</button>
          <button id="view-terminator" type="button">近地晨昏线</button>
          <button id="view-north" type="button">北极俯视</button>
          <button id="btn-reset-view" type="button">重置视角</button>
        </div>
        <div class="hint">全局视角看公转轨道；近地晨昏线 / 北极俯视可查看地轴、赤道、回归线与极圈的全部标注。</div>
      </section>

      <section class="panel-section">
        <div class="readout-grid">
          <div class="readout"><span class="readout-label">太阳直射点纬度</span><span class="readout-value" id="readout-declination">23.4°（北纬）</span></div>
          <div class="readout"><span class="readout-label">北回归线正午太阳高度</span><span class="readout-value" id="readout-altitude-tropic">90.0°</span></div>
          <div class="readout"><span class="readout-label">赤道正午太阳高度</span><span class="readout-value" id="readout-altitude-equator">66.6°</span></div>
          <div class="readout"><span class="readout-label">北纬 40° 昼夜</span><span class="readout-value" id="readout-daylength">昼长夜短 · 约 14.8 小时</span></div>
        </div>
      </section>

      <section class="panel-section">
        <div class="seg">
          <button id="btn-checkpoint" type="button" class="amber">检查点：倾角对比</button>
          <button id="btn-stuck" type="button" class="primary">这里卡住了</button>
        </div>
        <div class="hint">「北回归线」纬度随倾角变化：倾角 0° 时直射点固定在赤道。</div>
      </section>
    </aside>
  </main>

  <script>
    (function () {
      'use strict';

      var DEG = Math.PI / 180;
      var RAD = 180 / Math.PI;
      var EARTH_RADIUS = 1.15;
      var SUN_RADIUS = 0.6;
      var ORBIT_RADIUS = 6.4;
      var AXIS_LENGTH = 1.42;
      var ORBIT_SPEED_DEG = 4;
      var ROTATION_SPEED_RAD = 0.34;
      var VIEW_LABELS = { global: '全局公转', terminator: '近地晨昏线', north: '北极俯视' };
      var SEASON_KEYS = [
        { key: 'spring', angle: 0, name: '春分', day: 79, buttonId: 'season-spring' },
        { key: 'summer', angle: 90, name: '夏至', day: 172, buttonId: 'season-summer' },
        { key: 'autumn', angle: 180, name: '秋分', day: 266, buttonId: 'season-autumn' },
        { key: 'winter', angle: 270, name: '冬至', day: 356, buttonId: 'season-winter' }
      ];
      var MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

      var bridge = window.TutorBridge;
      var state = {
        tiltDeg: 23.44,
        orbitAngleDeg: 90,
        speed: 1,
        rotationPaused: false,
        orbitPaused: false,
        viewMode: 'global',
        theme: bridge && typeof bridge.getTheme === 'function' ? bridge.getTheme() : 'dark',
        ready: false,
        contextLost: false,
        followEarth: false,
        autoSyncBucket: Math.floor(90 / 15),
        lastAutoSyncAt: 0
      };

      function byId(id) { return document.getElementById(id); }

      var elements = {
        tiltSlider: byId('tilt-slider'),
        orbitSlider: byId('orbit-slider'),
        speedSlider: byId('speed-slider'),
        readoutTilt: byId('readout-tilt'),
        readoutOrbit: byId('readout-orbit'),
        readoutSpeed: byId('readout-speed'),
        readoutDeclination: byId('readout-declination'),
        readoutAltitudeTropic: byId('readout-altitude-tropic'),
        readoutAltitudeEquator: byId('readout-altitude-equator'),
        readoutDaylength: byId('readout-daylength'),
        readoutView: byId('readout-view'),
        btnToggleRotation: byId('btn-toggle-rotation'),
        btnToggleOrbit: byId('btn-toggle-orbit'),
        viewButtons: {
          global: byId('view-global'),
          terminator: byId('view-terminator'),
          north: byId('view-north')
        },
        seasonButtons: {
          spring: byId('season-spring'),
          summer: byId('season-summer'),
          autumn: byId('season-autumn'),
          winter: byId('season-winter')
        },
        fallback: byId('earth-fallback'),
        fallbackMessage: byId('earth-fallback-message'),
        status: byId('earth-status')
      };

      var three = null;
      var texture = null;
      var textureCanvas = null;
      var textureContext = null;
      var labelElements = null;
      var labelObjects = null;
      var lastFrameTime = 0;
      var lastReadoutAt = 0;

      function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
      }
      function norm360(deg) {
        return ((deg % 360) + 360) % 360;
      }
      function round(value, digits) {
        var factor = Math.pow(10, digits);
        return Math.round(value * factor) / factor;
      }

      function formatMonthDay(dayOfYear) {
        var day = Math.floor(dayOfYear);
        if (day < 1) day = 1;
        if (day > 365) day = 365;
        var month = 1;
        var remaining = day;
        while (month <= 12 && remaining > MONTH_DAYS[month - 1]) {
          remaining -= MONTH_DAYS[month - 1];
          month += 1;
        }
        if (month > 12) { month = 12; remaining = 31; }
        return month + '月' + remaining + '日';
      }

      function dateLabelForAngle(thetaDeg) {
        var t = norm360(thetaDeg);
        var quarter = Math.floor(t / 90) % 4;
        var start = SEASON_KEYS[quarter];
        var end = SEASON_KEYS[(quarter + 1) % 4];
        var endDay = quarter === 3 ? end.day + 365 : end.day;
        var fraction = (t - start.angle) / 90;
        var day = start.day + fraction * (endDay - start.day);
        return formatMonthDay(day);
      }

      function seasonInfoForAngle(thetaDeg) {
        var t = norm360(thetaDeg);
        var closest = null;
        var closestDiff = 999;
        var i;
        for (i = 0; i < SEASON_KEYS.length; i += 1) {
          var diff = Math.abs(((t - SEASON_KEYS[i].angle + 540) % 360) - 180);
          if (diff < closestDiff) {
            closestDiff = diff;
            closest = SEASON_KEYS[i];
          }
        }
        if (closest && closestDiff <= 4) {
          return { key: closest.key, label: closest.name, exact: true };
        }
        var segment = SEASON_KEYS[Math.floor(t / 90) % 4];
        var next = SEASON_KEYS[(Math.floor(t / 90) + 1) % 4];
        return {
          key: 'between',
          label: segment.name + '→' + next.name,
          exact: false
        };
      }

      function solarDeclinationDeg(tiltDeg, thetaDeg) {
        var eps = tiltDeg * DEG;
        var lambda = thetaDeg * DEG;
        return Math.asin(Math.sin(eps) * Math.sin(lambda)) * RAD;
      }

      function noonAltitudeDeg(latitudeDeg, declinationDeg) {
        return clamp(90 - Math.abs(latitudeDeg - declinationDeg), 0, 90);
      }

      function dayLengthHoursAt40N(declinationDeg) {
        var phi = 40 * DEG;
        var decl = declinationDeg * DEG;
        var cosH = -Math.tan(phi) * Math.tan(decl);
        if (cosH <= -1) return 24;
        if (cosH >= 1) return 0;
        var hourAngle = Math.acos(cosH) * RAD;
        return (2 * hourAngle) / 15;
      }

      function dayLengthTrend(declinationDeg) {
        if (declinationDeg > 0.3) return '昼长夜短';
        if (declinationDeg < -0.3) return '昼短夜长';
        return '昼夜平分';
      }

      function formatDeclination(declinationDeg) {
        if (declinationDeg > 0.05) return declinationDeg.toFixed(1) + '°（北纬）';
        if (declinationDeg < -0.05) return declinationDeg.toFixed(1) + '°（南纬）';
        return '0.0°';
      }

      function buildSnapshot() {
        var declination = solarDeclinationDeg(state.tiltDeg, state.orbitAngleDeg);
        var seasonInfo = seasonInfoForAngle(state.orbitAngleDeg);
        return {
          tiltDeg: round(state.tiltDeg, 2),
          orbitAngleDeg: round(state.orbitAngleDeg, 1),
          dateLabel: dateLabelForAngle(state.orbitAngleDeg),
          solarTerm: seasonInfo.label,
          solarDeclinationDeg: round(declination, 2),
          noonSolarAltitudeTropicDeg: round(noonAltitudeDeg(state.tiltDeg, declination), 2),
          noonSolarAltitudeEquatorDeg: round(noonAltitudeDeg(0, declination), 2),
          dayLengthHoursAt40N: round(dayLengthHoursAt40N(declination), 1),
          dayLengthTrend: dayLengthTrend(declination),
          viewMode: state.viewMode,
          timeSpeed: state.speed,
          rotationPaused: state.rotationPaused,
          orbitPaused: state.orbitPaused
        };
      }

      function syncState(reason) {
        if (!bridge || typeof bridge.syncState !== 'function') return;
        bridge.syncState(buildSnapshot(), reason);
      }

      function emitMilestone(kind, summary) {
        if (!bridge || typeof bridge.emitMilestone !== 'function') return;
        bridge.emitMilestone(kind, summary, buildSnapshot());
      }

      function updateControlState() {
        var declination = solarDeclinationDeg(state.tiltDeg, state.orbitAngleDeg);
        var seasonInfo = seasonInfoForAngle(state.orbitAngleDeg);
        elements.readoutTilt.textContent = state.tiltDeg.toFixed(2) + '°';
        elements.readoutOrbit.textContent = seasonInfo.label + ' · ' + dateLabelForAngle(state.orbitAngleDeg);
        elements.readoutSpeed.textContent = state.speed.toFixed(2) + '×';
        elements.readoutDeclination.textContent = formatDeclination(declination);
        elements.readoutAltitudeTropic.textContent = noonAltitudeDeg(state.tiltDeg, declination).toFixed(1) + '°';
        elements.readoutAltitudeEquator.textContent = noonAltitudeDeg(0, declination).toFixed(1) + '°';
        elements.readoutDaylength.textContent =
          dayLengthTrend(declination) + ' · 约 ' + dayLengthHoursAt40N(declination).toFixed(1) + ' 小时';
        elements.readoutView.textContent = VIEW_LABELS[state.viewMode] || state.viewMode;
        elements.btnToggleRotation.textContent = state.rotationPaused ? '自转：暂停' : '自转：运行中';
        elements.btnToggleOrbit.textContent = state.orbitPaused ? '公转：暂停' : '公转：运行中';

        elements.orbitSlider.value = String(Math.round(norm360(state.orbitAngleDeg)));
        elements.tiltSlider.value = String(state.tiltDeg);
        elements.speedSlider.value = String(state.speed);

        var viewKeys = Object.keys(elements.viewButtons);
        for (var i = 0; i < viewKeys.length; i += 1) {
          var viewButton = elements.viewButtons[viewKeys[i]];
          if (viewButton) {
            if (state.viewMode === viewKeys[i]) viewButton.classList.add('active');
            else viewButton.classList.remove('active');
          }
        }

        var exactSeason = seasonInfo.exact ? seasonInfo.key : '';
        var seasonKeys = Object.keys(elements.seasonButtons);
        for (var j = 0; j < seasonKeys.length; j += 1) {
          var seasonButton = elements.seasonButtons[seasonKeys[j]];
          if (seasonButton) {
            if (exactSeason === seasonKeys[j]) seasonButton.classList.add('active');
            else seasonButton.classList.remove('active');
          }
        }

        updateLabelTexts();
        updateLabelVisibility();
      }

      function updateLabelTexts() {
        if (!labelElements) return;
        labelElements.axis.textContent = '地轴 ' + state.tiltDeg.toFixed(2) + '°';
        labelElements.equator.textContent = '赤道 0°';
        labelElements.tropicN.textContent = '北回归线 ' + state.tiltDeg.toFixed(2) + '°N';
        labelElements.tropicS.textContent = '南回归线 ' + state.tiltDeg.toFixed(2) + '°S';
        var polarLatitude = 90 - state.tiltDeg;
        labelElements.polarN.textContent = '北极圈 ' + polarLatitude.toFixed(2) + '°N';
        labelElements.polarS.textContent = '南极圈 ' + polarLatitude.toFixed(2) + '°S';
      }

      function updateLabelVisibility() {
        if (!labelObjects) return;
        var showDetailedLabels = state.viewMode !== 'global';
        labelObjects.axis.visible = true;
        labelObjects.terminator.visible = true;
        labelObjects.equator.visible = showDetailedLabels;
        labelObjects.tropicN.visible = showDetailedLabels;
        labelObjects.tropicS.visible = showDetailedLabels;
        labelObjects.polarN.visible = showDetailedLabels;
        labelObjects.polarS.visible = showDetailedLabels;
      }

      function showFallback(message) {
        state.ready = false;
        document.body.dataset.earthState = 'fallback';
        if (elements.status) elements.status.textContent = 'WebGL 不可用';
        if (message && elements.fallbackMessage) elements.fallbackMessage.textContent = message;
        if (elements.fallback) elements.fallback.style.display = 'flex';
      }

      function orbitPosition(thetaDeg) {
        var radians = thetaDeg * DEG;
        return new THREE.Vector3(
          Math.cos(radians) * ORBIT_RADIUS,
          0,
          -Math.sin(radians) * ORBIT_RADIUS
        );
      }

      function axisVector(tiltDeg) {
        var radians = tiltDeg * DEG;
        return new THREE.Vector3(0, Math.cos(radians), Math.sin(radians));
      }

      function lonToX(longitudeDeg) {
        return ((longitudeDeg + 180) / 360) * textureCanvas.width;
      }
      function latToY(latitudeDeg) {
        return ((90 - latitudeDeg) / 180) * textureCanvas.height;
      }

      function drawLandPolygon(points, fillStyle) {
        var i;
        textureContext.beginPath();
        for (i = 0; i < points.length; i += 1) {
          var x = lonToX(points[i][0]);
          var y = latToY(points[i][1]);
          if (i === 0) textureContext.moveTo(x, y);
          else textureContext.lineTo(x, y);
        }
        textureContext.closePath();
        textureContext.fillStyle = fillStyle;
        textureContext.fill();
        textureContext.strokeStyle = 'rgba(238, 249, 255, 0.22)';
        textureContext.lineWidth = 1;
        textureContext.stroke();
      }

      function drawEarthTexture(tiltDeg) {
        if (!texture || !textureContext) return;
        var width = textureCanvas.width;
        var height = textureCanvas.height;
        var ctx = textureContext;
        ctx.clearRect(0, 0, width, height);

        var ocean = ctx.createLinearGradient(0, 0, 0, height);
        ocean.addColorStop(0, '#0a2b57');
        ocean.addColorStop(0.5, '#0d3d73');
        ocean.addColorStop(1, '#08234a');
        ctx.fillStyle = ocean;
        ctx.fillRect(0, 0, width, height);

        drawLandPolygon(
          [[-168, 70], [-140, 72], [-100, 72], [-80, 60], [-60, 48], [-70, 30], [-100, 20], [-115, 30], [-125, 48], [-140, 58]],
          '#3f7d52'
        );
        drawLandPolygon(
          [[-80, 10], [-60, 10], [-45, -10], [-40, -25], [-55, -55], [-70, -52], [-80, -20], [-82, 0]],
          '#4a8a58'
        );
        drawLandPolygon(
          [[-15, 35], [10, 38], [35, 30], [45, 10], [40, -10], [30, -35], [15, -35], [5, -5], [-15, 10]],
          '#6b8f4d'
        );
        drawLandPolygon(
          [[-10, 36], [0, 55], [20, 70], [40, 65], [45, 50], [25, 42], [10, 38]],
          '#4f8456'
        );
        drawLandPolygon(
          [[40, 70], [100, 75], [150, 70], [170, 60], [140, 45], [120, 30], [100, 10], [75, 8], [55, 20], [45, 40], [35, 55]],
          '#558a52'
        );
        drawLandPolygon(
          [[115, -10], [130, -10], [150, -20], [150, -38], [130, -40], [115, -30]],
          '#5b9258'
        );
        drawLandPolygon(
          [[-50, 60], [-20, 65], [-25, 80], [-55, 80], [-60, 70]],
          '#9cc5c9'
        );

        ctx.fillStyle = 'rgba(220, 240, 255, 0.72)';
        ctx.fillRect(0, 0, width, latToY(78));
        ctx.fillStyle = 'rgba(220, 240, 255, 0.84)';
        ctx.fillRect(0, latToY(-70), width, height - latToY(-70));

        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(150, 205, 255, 0.14)';
        var longitude;
        for (longitude = -180; longitude <= 180; longitude += 30) {
          var x = lonToX(longitude);
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
          ctx.stroke();
        }
        var latitude;
        for (latitude = -75; latitude <= 75; latitude += 15) {
          var y = latToY(latitude);
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(190, 225, 255, 0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, latToY(0));
        ctx.lineTo(width, latToY(0));
        ctx.stroke();

        ctx.setLineDash([10, 7]);
        ctx.strokeStyle = 'rgba(255, 200, 110, 0.95)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, latToY(tiltDeg));
        ctx.lineTo(width, latToY(tiltDeg));
        ctx.moveTo(0, latToY(-tiltDeg));
        ctx.lineTo(width, latToY(-tiltDeg));
        ctx.stroke();

        var polarLatitude = 90 - tiltDeg;
        ctx.strokeStyle = 'rgba(120, 230, 255, 0.85)';
        ctx.beginPath();
        ctx.moveTo(0, latToY(polarLatitude));
        ctx.lineTo(width, latToY(polarLatitude));
        ctx.moveTo(0, latToY(-polarLatitude));
        ctx.lineTo(width, latToY(-polarLatitude));
        ctx.stroke();
        ctx.setLineDash([]);

        texture.needsUpdate = true;
      }

      function createRing(color, opacity) {
        var points = [];
        var segments = 128;
        for (var i = 0; i < segments; i += 1) {
          var angle = (i / segments) * Math.PI * 2;
          points.push(new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)));
        }
        var geometry = new THREE.BufferGeometry().setFromPoints(points);
        var material = new THREE.LineBasicMaterial({ color: color, transparent: true, opacity: opacity });
        return new THREE.LineLoop(geometry, material);
      }

      function setRingLatitude(ring, latitudeDeg) {
        var latitude = latitudeDeg * DEG;
        var cosLat = Math.cos(latitude);
        var visible = Math.abs(cosLat) > 0.015;
        ring.visible = visible;
        if (!visible) return;
        var radius = EARTH_RADIUS * 1.008 * cosLat;
        ring.position.y = EARTH_RADIUS * 1.008 * Math.sin(latitude);
        ring.scale.set(radius, 1, radius);
      }

      function pointOnSphere(latitudeDeg, longitudeDeg, radius) {
        var latitude = latitudeDeg * DEG;
        var longitude = longitudeDeg * DEG;
        return new THREE.Vector3(
          radius * Math.cos(latitude) * Math.cos(longitude),
          radius * Math.sin(latitude),
          radius * Math.cos(latitude) * Math.sin(longitude)
        );
      }

      function createLabel(elementId, text, className, parent) {
        var element = document.createElement('span');
        element.id = elementId;
        element.textContent = text;
        element.className = 'earth-label ' + className;
        var object = new THREE.CSS2DObject(element);
        parent.add(object);
        return { element: element, object: object };
      }

      function setupThree() {
        if (
          !bridge ||
          typeof bridge.supportsWebGL !== 'function' ||
          !bridge.supportsWebGL()
        ) {
          showFallback('当前浏览器环境不支持 WebGL，3D 地球实验已降级为静态说明。请启用硬件加速或更换支持 WebGL 的浏览器。');
          return false;
        }
        if (!window.THREE) {
          showFallback('离线 3D 运行库未加载，3D 地球实验已降级为静态说明。');
          return false;
        }

        var viewport = byId('space-viewport');
        var width = viewport.clientWidth || 480;
        var height = viewport.clientHeight || 520;

        var renderer;
        try {
          renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        } catch (error) {
          showFallback('当前浏览器环境无法创建 WebGL 上下文，3D 地球实验已降级为静态说明。');
          return false;
        }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height, false);
        renderer.domElement.id = 'earth-canvas';
        viewport.insertBefore(renderer.domElement, viewport.firstChild);

        var labelRenderer = new THREE.CSS2DRenderer();
        labelRenderer.setSize(width, height);
        labelRenderer.domElement.id = 'earth-labels';
        viewport.appendChild(labelRenderer.domElement);

        var scene = new THREE.Scene();
        scene.background = new THREE.Color('#050913');
        var camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 220);
        camera.position.set(14, 10, 15);

        var controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.enablePan = false;
        controls.minDistance = 1.8;
        controls.maxDistance = 40;
        controls.rotateSpeed = 0.7;
        controls.zoomSpeed = 0.8;

        var ambientLight = new THREE.AmbientLight(0x6f8fd8, 0.55);
        scene.add(ambientLight);
        var sunLight = new THREE.DirectionalLight(0xfff2d6, 3.4);
        sunLight.position.set(0, 0, 0);
        scene.add(sunLight);

        var earthTiltGroup = new THREE.Group();
        scene.add(earthTiltGroup);
        sunLight.target = earthTiltGroup;

        textureCanvas = document.createElement('canvas');
        textureCanvas.width = 1024;
        textureCanvas.height = 512;
        textureContext = textureCanvas.getContext('2d');
        texture = new THREE.CanvasTexture(textureCanvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;

        var earthMesh = new THREE.Mesh(
          new THREE.SphereGeometry(EARTH_RADIUS, 64, 48),
          new THREE.MeshStandardMaterial({ map: texture, roughness: 0.92, metalness: 0 })
        );
        earthMesh.rotation.y = 2.2;
        earthTiltGroup.add(earthMesh);

        var atmosphere = new THREE.Mesh(
          new THREE.SphereGeometry(EARTH_RADIUS * 1.045, 48, 32),
          new THREE.MeshBasicMaterial({
            color: 0x6fb7ff,
            transparent: true,
            opacity: 0.09,
            side: THREE.BackSide,
            depthWrite: false
          })
        );
        earthTiltGroup.add(atmosphere);

        var axisLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, -AXIS_LENGTH, 0),
            new THREE.Vector3(0, AXIS_LENGTH, 0)
          ]),
          new THREE.LineBasicMaterial({ color: 0xffc266, transparent: true, opacity: 0.9 })
        );
        earthTiltGroup.add(axisLine);

        var axisTip = new THREE.Mesh(
          new THREE.ConeGeometry(0.06, 0.2, 12),
          new THREE.MeshBasicMaterial({ color: 0xffc266 })
        );
        axisTip.position.set(0, AXIS_LENGTH + 0.05, 0);
        earthTiltGroup.add(axisTip);

        var equatorRing = createRing(0x9ad7ff, 0.75);
        var tropicNRing = createRing(0xffc266, 0.85);
        var tropicSRing = createRing(0xffc266, 0.85);
        var polarNRing = createRing(0x7de3ff, 0.75);
        var polarSRing = createRing(0x7de3ff, 0.75);
        earthTiltGroup.add(equatorRing);
        earthTiltGroup.add(tropicNRing);
        earthTiltGroup.add(tropicSRing);
        earthTiltGroup.add(polarNRing);
        earthTiltGroup.add(polarSRing);
        setRingLatitude(equatorRing, 0);

        var axisLabel = createLabel('earth-axis-label', '地轴 23.44°', 'earth-label-axis', earthTiltGroup);
        axisLabel.object.position.set(0, AXIS_LENGTH + 0.16, 0);
        var equatorLabel = createLabel('earth-equator-label', '赤道 0°', 'earth-label-equator', earthTiltGroup);
        var tropicNLabel = createLabel('earth-tropic-n-label', '北回归线 23.44°N', 'earth-label-tropic', earthTiltGroup);
        var tropicSLabel = createLabel('earth-tropic-s-label', '南回归线 23.44°S', 'earth-label-tropic', earthTiltGroup);
        var polarNLabel = createLabel('earth-polar-n-label', '北极圈 66.56°N', 'earth-label-polar', earthTiltGroup);
        var polarSLabel = createLabel('earth-polar-s-label', '南极圈 66.56°S', 'earth-label-polar', earthTiltGroup);
        var terminatorLabel = createLabel(
          'earth-terminator-label',
          '晨昏线',
          'earth-label-terminator',
          earthTiltGroup
        );

        labelElements = {
          axis: axisLabel.element,
          equator: equatorLabel.element,
          tropicN: tropicNLabel.element,
          tropicS: tropicSLabel.element,
          polarN: polarNLabel.element,
          polarS: polarSLabel.element,
          terminator: terminatorLabel.element
        };
        labelObjects = {
          axis: axisLabel.object,
          equator: equatorLabel.object,
          tropicN: tropicNLabel.object,
          tropicS: tropicSLabel.object,
          polarN: polarNLabel.object,
          polarS: polarSLabel.object,
          terminator: terminatorLabel.object
        };

        function positionLatitudeLabels() {
          var labelRadius = EARTH_RADIUS * 1.16;
          equatorLabel.object.position.copy(pointOnSphere(0, 18, labelRadius));
          tropicNLabel.object.position.copy(pointOnSphere(state.tiltDeg, 52, labelRadius));
          tropicSLabel.object.position.copy(pointOnSphere(-state.tiltDeg, -52, labelRadius));
          polarNLabel.object.position.copy(pointOnSphere(90 - state.tiltDeg, 104, labelRadius));
          polarSLabel.object.position.copy(pointOnSphere(-(90 - state.tiltDeg), -104, labelRadius));
        }

        function positionTerminatorLabel() {
          var worldSunDirection = new THREE.Vector3(0, 0, 0)
            .sub(earthTiltGroup.position)
            .normalize();
          var tiltRadians = state.tiltDeg * DEG;
          var cosTilt = Math.cos(tiltRadians);
          var sinTilt = Math.sin(tiltRadians);
          var localX = worldSunDirection.x;
          var localZ = -worldSunDirection.y * sinTilt + worldSunDirection.z * cosTilt;
          var tangentX = -localZ;
          var tangentZ = localX;
          var tangentLength = Math.sqrt(tangentX * tangentX + tangentZ * tangentZ);
          if (tangentLength < 0.0001) {
            tangentX = 1;
            tangentZ = 0;
            tangentLength = 1;
          }
          tangentX /= tangentLength;
          tangentZ /= tangentLength;
          var labelRadius = EARTH_RADIUS * 1.18;
          terminatorLabel.object.position.set(
            tangentX * labelRadius,
            0.06,
            tangentZ * labelRadius
          );
        }

        function updateRingsAndLabels() {
          setRingLatitude(equatorRing, 0);
          setRingLatitude(tropicNRing, state.tiltDeg);
          setRingLatitude(tropicSRing, -state.tiltDeg);
          setRingLatitude(polarNRing, 90 - state.tiltDeg);
          setRingLatitude(polarSRing, -(90 - state.tiltDeg));
          positionLatitudeLabels();
          positionTerminatorLabel();
        }

        var sunMesh = new THREE.Mesh(
          new THREE.SphereGeometry(SUN_RADIUS, 32, 24),
          new THREE.MeshBasicMaterial({ color: 0xffd27a })
        );
        scene.add(sunMesh);
        var sunGlow = new THREE.Mesh(
          new THREE.SphereGeometry(SUN_RADIUS * 1.7, 24, 18),
          new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.12, depthWrite: false })
        );
        scene.add(sunGlow);
        var sunLabel = createLabel('earth-sun-label', '太阳', 'earth-label-sun', scene);
        sunLabel.object.position.set(0, SUN_RADIUS + 0.42, 0);

        var orbitPoints = [];
        for (var orbitIndex = 0; orbitIndex < 200; orbitIndex += 1) {
          var orbitAngle = (orbitIndex / 200) * Math.PI * 2;
          orbitPoints.push(
            new THREE.Vector3(
              Math.cos(orbitAngle) * ORBIT_RADIUS,
              0,
              -Math.sin(orbitAngle) * ORBIT_RADIUS
            )
          );
        }
        var orbitLine = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(orbitPoints),
          new THREE.LineBasicMaterial({ color: 0x5e7fae, transparent: true, opacity: 0.55 })
        );
        scene.add(orbitLine);

        var seasonMarkerColors = [0x7dd3fc, 0xffc266, 0xf59e0b, 0x93c5fd];
        var seasonLabelText = ['春分', '夏至', '秋分', '冬至'];
        var seasonLabelObjects = [];
        for (var markerIndex = 0; markerIndex < SEASON_KEYS.length; markerIndex += 1) {
          var markerPosition = orbitPosition(SEASON_KEYS[markerIndex].angle);
          var marker = new THREE.Mesh(
            new THREE.SphereGeometry(0.075, 12, 10),
            new THREE.MeshBasicMaterial({ color: seasonMarkerColors[markerIndex] })
          );
          marker.position.copy(markerPosition);
          scene.add(marker);
          var seasonLabel = createLabel(
            'earth-season-' + SEASON_KEYS[markerIndex].key + '-label',
            seasonLabelText[markerIndex],
            'earth-label-season',
            scene
          );
          seasonLabel.object.position.set(markerPosition.x, 0.34, markerPosition.z);
          seasonLabelObjects.push(seasonLabel.object);
        }

        function updateSeasonLabelVisibility() {
          for (var i = 0; i < seasonLabelObjects.length; i += 1) {
            var difference = Math.abs(
              ((norm360(state.orbitAngleDeg) - SEASON_KEYS[i].angle + 540) % 360) - 180
            );
            seasonLabelObjects[i].visible = difference > 10;
          }
        }

        var starGeometry = new THREE.BufferGeometry();
        var starPositions = [];
        var seed = 20260101;
        function nextRandom() {
          seed = (seed * 16807) % 2147483647;
          return (seed - 1) / 2147483646;
        }
        for (var starIndex = 0; starIndex < 420; starIndex += 1) {
          var radius = 26 + nextRandom() * 24;
          var theta = nextRandom() * Math.PI * 2;
          var phi = Math.acos(2 * nextRandom() - 1);
          starPositions.push(
            radius * Math.sin(phi) * Math.cos(theta),
            radius * Math.cos(phi) * 0.72,
            radius * Math.sin(phi) * Math.sin(theta)
          );
        }
        starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
        var stars = new THREE.Points(
          starGeometry,
          new THREE.PointsMaterial({
            color: 0x9fc4ff,
            size: 0.13,
            sizeAttenuation: true,
            transparent: true,
            opacity: 0.75,
            depthWrite: false
          })
        );
        scene.add(stars);

        var earthPosition = orbitPosition(state.orbitAngleDeg);
        var previousEarthPosition = earthPosition.clone();
        earthTiltGroup.position.copy(earthPosition);

        function applyView(mode) {
          var targetEarth = state.viewMode !== 'global';
          state.followEarth = targetEarth;
          var focus = targetEarth ? earthTiltGroup.position : new THREE.Vector3(0, 0, 0);
          controls.target.copy(focus);

          if (mode === 'terminator') {
            camera.up.set(0, 1, 0);
            var sunDirection = new THREE.Vector3(0, 0, 0).sub(earthTiltGroup.position).normalize();
            var axis = axisVector(state.tiltDeg);
            var side = new THREE.Vector3().crossVectors(sunDirection, axis);
            if (side.lengthSq() < 0.0001) side.set(1, 0, 0);
            side.normalize();
            camera.position.copy(earthTiltGroup.position).addScaledVector(side, 3.9);
            camera.position.y += 1.05;
          } else if (mode === 'north') {
            camera.up.set(0, 0, -1);
            var northAxis = axisVector(state.tiltDeg);
            camera.position.copy(earthTiltGroup.position).addScaledVector(northAxis, 4.2);
          } else {
            camera.up.set(0, 1, 0);
            var fitRadius = ORBIT_RADIUS + 1.75;
            var halfHeightTan = Math.tan((camera.fov * DEG) / 2);
            var halfWidthTan = halfHeightTan * camera.aspect;
            var fitDistance = fitRadius / Math.min(halfHeightTan, halfWidthTan);
            var direction = new THREE.Vector3(0.62, 0.45, 0.64).normalize();
            camera.position.copy(direction.multiplyScalar(fitDistance));
          }
          previousEarthPosition.copy(earthTiltGroup.position);
          controls.update();
        }

        function resize() {
          var nextWidth = viewport.clientWidth || 480;
          var nextHeight = viewport.clientHeight || 520;
          renderer.setSize(nextWidth, nextHeight, false);
          labelRenderer.setSize(nextWidth, nextHeight);
          camera.aspect = nextWidth / nextHeight;
          camera.updateProjectionMatrix();
        }
        if (typeof ResizeObserver === 'function') {
          new ResizeObserver(resize).observe(viewport);
        } else {
          window.addEventListener('resize', resize);
        }

        renderer.domElement.addEventListener(
          'webglcontextlost',
          function (event) {
            event.preventDefault();
            state.contextLost = true;
            showFallback('WebGL 上下文已丢失，3D 地球实验已降级为静态说明。请刷新页面或启用硬件加速。');
          },
          false
        );

        three = {
          renderer: renderer,
          labelRenderer: labelRenderer,
          scene: scene,
          camera: camera,
          controls: controls,
          earthTiltGroup: earthTiltGroup,
          earthMesh: earthMesh,
          applyView: applyView,
          resize: resize,
          updateRingsAndLabels: updateRingsAndLabels,
          previousEarthPosition: previousEarthPosition
        };

        drawEarthTexture(state.tiltDeg);
        earthTiltGroup.rotation.x = state.tiltDeg * DEG;
        updateRingsAndLabels();
        updateLabelTexts();
        applyView('global');
        updateControlState();

        state.ready = true;
        state.contextLost = false;
        document.body.dataset.earthState = 'ready';
        if (elements.status) elements.status.textContent = '3D 就绪';

        function animateFrame() {
          if (state.contextLost || !state.ready) return;
          requestAnimationFrame(animateFrame);
          var now = performance.now();
          var deltaSeconds = Math.min(0.05, (now - lastFrameTime) / 1000);
          if (!(deltaSeconds > 0)) deltaSeconds = 0;
          lastFrameTime = now;

          if (!state.orbitPaused) {
            state.orbitAngleDeg = norm360(
              state.orbitAngleDeg + deltaSeconds * ORBIT_SPEED_DEG * state.speed
            );
            var bucket = Math.floor(norm360(state.orbitAngleDeg) / 15);
            if (bucket !== state.autoSyncBucket) {
              state.autoSyncBucket = bucket;
              syncState('orbit_auto');
            }
          }
          if (!state.rotationPaused) {
            earthMesh.rotation.y += deltaSeconds * ROTATION_SPEED_RAD * state.speed;
          }

          var nextPosition = orbitPosition(state.orbitAngleDeg);
          if (state.followEarth) {
            var deltaPosition = nextPosition.clone().sub(previousEarthPosition);
            camera.position.add(deltaPosition);
            controls.target.add(deltaPosition);
          }
          earthTiltGroup.position.copy(nextPosition);
          previousEarthPosition.copy(nextPosition);
          positionTerminatorLabel();
          updateSeasonLabelVisibility();

          controls.update();
          renderer.render(scene, camera);
          labelRenderer.render(scene, camera);

          if (now - lastReadoutAt > 120) {
            lastReadoutAt = now;
            updateControlState();
          }
        }

        lastFrameTime = performance.now();
        requestAnimationFrame(animateFrame);
        return true;
      }

      function updateTiltVisuals() {
        if (!three) return;
        three.earthTiltGroup.rotation.x = state.tiltDeg * DEG;
        drawEarthTexture(state.tiltDeg);
        three.updateRingsAndLabels();
        updateLabelTexts();
      }

      function placeEarthImmediately() {
        if (!three) return;
        var nextPosition = orbitPosition(state.orbitAngleDeg);
        three.earthTiltGroup.position.copy(nextPosition);
        three.previousEarthPosition.copy(nextPosition);
        three.controls.update();
      }

      function setOrbitAngle(angleDeg, reason) {
        state.orbitAngleDeg = norm360(angleDeg);
        state.autoSyncBucket = Math.floor(state.orbitAngleDeg / 15);
        placeEarthImmediately();
        updateControlState();
        syncState(reason);
      }

      function bindControls() {
        elements.tiltSlider.addEventListener('input', function () {
          var nextTilt = clamp(parseFloat(elements.tiltSlider.value), 0, 45);
          if (!isFinite(nextTilt)) return;
          state.tiltDeg = nextTilt;
          updateTiltVisuals();
          updateControlState();
          syncState('tilt_change');
        });

        elements.orbitSlider.addEventListener('input', function () {
          var nextAngle = clamp(parseFloat(elements.orbitSlider.value), 0, 360);
          if (!isFinite(nextAngle)) return;
          setOrbitAngle(nextAngle, 'orbit_angle');
        });

        elements.speedSlider.addEventListener('input', function () {
          var nextSpeed = clamp(parseFloat(elements.speedSlider.value), 0.25, 4);
          if (!isFinite(nextSpeed)) return;
          state.speed = nextSpeed;
          updateControlState();
          syncState('speed_change');
        });

        var seasonReasons = {
          spring: 'season_spring',
          summer: 'season_summer',
          autumn: 'season_autumn',
          winter: 'season_winter'
        };
        for (var s = 0; s < SEASON_KEYS.length; s += 1) {
          (function (season) {
            var button = elements.seasonButtons[season.key];
            if (!button) return;
            button.addEventListener('click', function () {
              setOrbitAngle(season.angle, seasonReasons[season.key]);
            });
          })(SEASON_KEYS[s]);
        }

        elements.btnToggleRotation.addEventListener('click', function () {
          state.rotationPaused = !state.rotationPaused;
          updateControlState();
          syncState('toggle_rotation');
        });

        elements.btnToggleOrbit.addEventListener('click', function () {
          state.orbitPaused = !state.orbitPaused;
          state.autoSyncBucket = Math.floor(norm360(state.orbitAngleDeg) / 15);
          updateControlState();
          syncState('toggle_orbit');
        });

        var viewKeys = Object.keys(elements.viewButtons);
        for (var v = 0; v < viewKeys.length; v += 1) {
          (function (mode) {
            var button = elements.viewButtons[mode];
            if (!button) return;
            button.addEventListener('click', function () {
              state.viewMode = mode;
              if (three) three.applyView(mode);
              updateControlState();
              syncState('view_mode');
            });
          })(viewKeys[v]);
        }

        byId('btn-reset-view').addEventListener('click', function () {
          if (three) three.applyView(state.viewMode);
          updateControlState();
          syncState('reset_view');
        });

        byId('btn-checkpoint').addEventListener('click', function () {
          var seasonInfo = seasonInfoForAngle(state.orbitAngleDeg);
          emitMilestone(
            'checkpoint',
            '已完成倾角对比检查点：当前倾角 ' + state.tiltDeg.toFixed(2) + '°，节气 ' +
              seasonInfo.label + '。请结合太阳直射点与昼夜长短给出下一步引导。'
          );
        });

        byId('btn-stuck').addEventListener('click', function () {
          var seasonInfo = seasonInfoForAngle(state.orbitAngleDeg);
          emitMilestone(
            'stuck',
            '用户在地球公转 3D 实验卡住：地轴倾角 ' + state.tiltDeg.toFixed(2) + '°，当前节气 ' +
              seasonInfo.label + '。请结合画面给出苏格拉底式点拨。'
          );
        });
      }

      function applyInitialTheme() {
        document.body.dataset.earthTheme = state.theme;
        if (bridge && typeof bridge.onThemeChange === 'function') {
          bridge.onThemeChange(function (theme) {
            state.theme = theme;
            document.body.dataset.earthTheme = theme;
            if (three) {
              three.scene.background = new THREE.Color(theme === 'light' ? '#07101f' : '#050913');
            }
          });
        }
      }

      function boot() {
        applyInitialTheme();
        bindControls();
        updateControlState();
        var initialized = setupThree();
        if (!initialized) {
          syncState('webgl_unavailable');
          return;
        }
        syncState('init');
      }

      boot();
    })();
  </script>
</body>
</html>`;
