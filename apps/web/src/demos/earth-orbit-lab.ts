/**
 * 免 API Key 精品交互课件 #6：地球自转、公转与四季成因。
 * 零外部 CDN / 贴图 / 模型依赖，基于沙箱按需离线注入的 window.THREE 与精炼 GLSL 着色器程序化渲染，
 * 通过 window.TutorBridge 同步教学参数、触发里程碑点拨并优雅降级 WebGL 环境故障。
 */
export const EARTH_ORBIT_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
html,body{margin:0;height:100%}
body{padding:8px;overflow:hidden;font-size:12px;line-height:1.45}
.earth-main{height:100%;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 252px;gap:8px}
#space-viewport{position:relative;min-width:0;min-height:0;overflow:hidden;border:1px solid var(--ct-border);border-radius:12px;background:#040812}
#earth-canvas,#earth-labels{position:absolute;inset:0;width:100%;height:100%}
#earth-canvas{display:block}
#earth-labels{z-index:2;pointer-events:none;overflow:hidden}
.hud-top,.hud-hint{position:absolute;left:10px;z-index:4;pointer-events:none;border-radius:999px}
.hud-top{top:10px;display:flex;align-items:center;gap:8px;padding:4px 10px;border:1px solid rgba(148,179,224,.22);background:rgba(6,12,24,.72);backdrop-filter:blur(8px);color:#e6eefc}
.hud-title{margin:0;font-size:11.5px;font-weight:600;color:#eef4ff}
.hud-sep{width:1px;height:11px;background:rgba(148,179,224,.28)}
.hud-status{display:inline-flex;align-items:center;gap:5px;font-size:10px;color:#b7c8e6;white-space:nowrap}
.status-dot{width:6px;height:6px;border-radius:50%;background:#34d399;box-shadow:0 0 6px rgba(52,211,153,.75)}
.hud-hint{bottom:10px;padding:3px 8px;background:rgba(6,12,24,.52);color:rgba(196,214,242,.78);font-size:10px}
.earth-label{display:inline-block;padding:1px 6px;border:1px solid var(--ct-border-strong);border-radius:999px;background:var(--ct-surface);color:var(--ct-text);font-size:10px;font-weight:600;line-height:1.45;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.24)}
.el-axis,.el-tropic,.el-sun{color:var(--ct-amber)}
.el-polar{color:var(--ct-teal)}
.el-eq,.el-term{color:var(--ct-accent-ink)}
.el-season{color:var(--ct-text-2);font-weight:500}
#earth-fallback{position:absolute;inset:0;z-index:10;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(4,8,18,.88)}
.fb-card{max-width:340px;border-color:var(--ct-border-strong)}
.fb-t{margin:0 0 6px;font-size:13px;font-weight:600}
.fb-p{margin:0;font-size:11.5px;line-height:1.65;color:var(--ct-text-2)}
#control-panel{min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--ct-border);border-radius:12px;background:var(--ct-surface)}
.psec{display:flex;flex-direction:column;gap:5px;padding-bottom:8px;border-bottom:1px solid var(--ct-border)}
.psec:last-child{padding-bottom:0;border-bottom:0}
.plbl{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;font-weight:500;color:var(--ct-text-2)}
.pval{color:var(--ct-text);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
input[type="range"]{width:100%;height:16px;margin:0}
.seg{display:flex;flex-wrap:wrap;gap:4px}
button{height:27px;padding:0 8px;border-color:var(--ct-border);border-radius:7px;font-size:11px;white-space:nowrap}
button.active{background:var(--ct-accent-soft);border-color:var(--ct-accent);color:var(--ct-accent-ink)}
button.primary{background:var(--ct-accent);border-color:var(--ct-accent);color:var(--ct-accent-contrast)}
button.primary:hover:not(:disabled){background:var(--ct-accent-hover);border-color:var(--ct-accent-hover)}
button.amber{background:var(--ct-amber-soft);border-color:var(--ct-amber);color:var(--ct-amber)}
.readout-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
.readout{display:flex;flex-direction:column;gap:2px;padding:6px 7px;border:1px solid var(--ct-border);border-radius:8px;background:var(--ct-surface-2)}
.rlbl{font-size:9.5px;color:var(--ct-text-3)}
.rval{font-size:11px;font-weight:600;color:var(--ct-text);font-variant-numeric:tabular-nums}
.hint{font-size:10px;line-height:1.5;color:var(--ct-text-3)}
@media (max-width:760px){body{overflow:auto}.earth-main{height:auto;grid-template-columns:1fr}#space-viewport{height:360px;min-height:360px}#control-panel{overflow:visible}}
</style>
</head>
<body data-earth-state="booting" data-earth-theme="dark">
<main class="earth-main">
<section id="space-viewport" aria-label="三维太阳与地球公转视口">
<div class="hud-top">
<h1 class="hud-title">地球自转、公转与四季成因</h1>
<span class="hud-sep" aria-hidden="true"></span>
<span class="hud-status"><span class="status-dot"></span><span id="earth-status">初始化中</span></span>
</div>
<div class="hud-hint">拖拽旋转 · 滚轮缩放 · 右侧调节参数</div>
<div id="earth-fallback" role="alert">
<div class="ct-card fb-card">
<h2 class="fb-t">3D 视口已降级</h2>
<p class="fb-p" id="earth-fallback-message">当前浏览器环境不支持 WebGL，3D 地球实验已降级为静态说明。请启用硬件加速或更换支持 WebGL 的浏览器。</p>
</div>
</div>
</section>
<aside id="control-panel" aria-label="实验参数控制">
<section class="psec">
<div class="plbl"><span>地轴倾角（黄赤交角）</span><strong class="pval" id="readout-tilt">23.44°</strong></div>
<input id="tilt-slider" type="range" min="0" max="45" step="0.01" value="23.44" aria-label="地轴倾角" />
<div class="hint">0° 无四季差异；45° 极昼极夜范围大幅扩张。</div>
</section>
<section class="psec">
<div class="plbl"><span>公转位置（节气/日期）</span><strong class="pval" id="readout-orbit">夏至 · 6月21日</strong></div>
<input id="orbit-slider" type="range" min="0" max="360" step="1" value="90" aria-label="公转位置" />
<div class="seg">
<button id="season-spring">春分</button>
<button id="season-summer" class="active">夏至</button>
<button id="season-autumn">秋分</button>
<button id="season-winter">冬至</button>
</div>
</section>
<section class="psec">
<div class="plbl"><span>时间流速</span><strong class="pval" id="readout-speed">1.00×</strong></div>
<input id="speed-slider" type="range" min="0.25" max="4" step="0.25" value="1" aria-label="时间流速" />
<div class="seg">
<button id="btn-toggle-rotation">自转：运行中</button>
<button id="btn-toggle-orbit">公转：运行中</button>
</div>
</section>
<section class="psec">
<div class="plbl"><span>观察视角</span><strong class="pval" id="readout-view">全局公转</strong></div>
<div class="seg">
<button id="view-global" class="active">全局公转</button>
<button id="view-terminator">近地晨昏线</button>
<button id="view-north">北极俯视</button>
<button id="btn-reset-view">重置视角</button>
<button id="btn-toggle-guides" class="active">辅助线：显示</button>
</div>
</section>
<section class="psec">
<div class="readout-grid">
<div class="readout"><span class="rlbl">太阳直射点</span><span class="rval" id="readout-declination">23.4°（北纬）</span></div>
<div class="readout"><span class="rlbl">北回归线正午</span><span class="rval" id="readout-altitude-tropic">90.0°</span></div>
<div class="readout"><span class="rlbl">赤道正午高度</span><span class="rval" id="readout-altitude-equator">66.6°</span></div>
<div class="readout"><span class="rlbl">北纬 40° 昼夜</span><span class="rval" id="readout-daylength">昼长夜短 · 约 14.8 小时</span></div>
</div>
</section>
<section class="psec">
<div class="seg">
<button id="btn-checkpoint" class="amber">检查点：倾角对比</button>
<button id="btn-stuck" class="primary">这里卡住了</button>
</div>
<div class="hint">直射点在南北回归线间往返；倾角 0° 时恒定于赤道。</div>
</section>
</aside>
</main>
<script>
(() => {
'use strict';
const M = Math, PI = M.PI, DEG = PI / 180, RAD = 180 / PI;
const EARTH_R = 0.95, SUN_R = 1.45, ORBIT_R = 7.2, AXIS_LEN = 1.32;
const VIEW_NAMES = { global: '全局公转', terminator: '近地晨昏线', north: '北极俯视' };
const SEASONS = [
['spring', 0, '春分', 79, 0x7dd3fc],
['summer', 90, '夏至', 172, 0xffc266],
['autumn', 180, '秋分', 266, 0xf59e0b],
['winter', 270, '冬至', 356, 0x93c5fd]
];
const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const bridge = window.TutorBridge;
const $ = (id) => document.getElementById(id);
const on = (id, ev, fn) => $(id).addEventListener(ev, fn);
const st = {
tilt: 23.44, orb: 90, speed: 1, rotP: false, orbP: false, guides: true, view: 'global',
theme: bridge && typeof bridge.getTheme === 'function' ? bridge.getTheme() : 'dark',
ready: false, lost: false, follow: false, dragged: false, bucket: 6
};
let ctx3 = null, lblEl = null, lblObj = null, lastT = 0, lastUi = 0;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const norm = (d) => ((d % 360) + 360) % 360;
const rnd = (v, d) => { const f = 10 ** d; return M.round(v * f) / f; };
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dateFor = (deg) => {
const t = norm(deg), q = M.floor(t / 90) % 4, s = SEASONS[q], e = SEASONS[(q + 1) % 4];
let d = clamp(M.floor(s[3] + ((t - s[1]) / 90) * ((q === 3 ? e[3] + 365 : e[3]) - s[3])), 1, 365), m = 1;
while (m <= 12 && d > MDAYS[m - 1]) { d -= MDAYS[m - 1]; m += 1; }
return m + '月' + d + '日';
};
const seasonFor = (deg) => {
const t = norm(deg);
let best = null, bd = 999;
for (const s of SEASONS) {
const df = M.abs(((t - s[1] + 540) % 360) - 180);
if (df < bd) { bd = df; best = s; }
}
if (best && bd <= 4) return { k: best[0], label: best[2], exact: true };
const q = M.floor(t / 90) % 4;
return { k: '', label: SEASONS[q][2] + '→' + SEASONS[(q + 1) % 4][2], exact: false };
};
const declDeg = (tilt, orb) => M.asin(M.sin(tilt * DEG) * M.sin(orb * DEG)) * RAD;
const noonAlt = (lat, dec) => clamp(90 - M.abs(lat - dec), 0, 90);
const dayHrs = (dec) => {
const c = -M.tan(40 * DEG) * M.tan(dec * DEG);
return c <= -1 ? 24 : c >= 1 ? 0 : (2 * M.acos(c) * RAD) / 15;
};
const trend = (dec) => (dec > 0.3 ? '昼长夜短' : dec < -0.3 ? '昼短夜长' : '昼夜平分');
const fmtDec = (dec) => (dec > 0.05 ? dec.toFixed(1) + '°（北纬）' : dec < -0.05 ? dec.toFixed(1) + '°（南纬）' : '0.0°');
const snap = () => {
const dec = declDeg(st.tilt, st.orb), s = seasonFor(st.orb);
return {
tiltDeg: rnd(st.tilt, 2), orbitAngleDeg: rnd(st.orb, 1),
dateLabel: dateFor(st.orb), solarTerm: s.label, solarDeclinationDeg: rnd(dec, 2),
noonSolarAltitudeTropicDeg: rnd(noonAlt(st.tilt, dec), 2),
noonSolarAltitudeEquatorDeg: rnd(noonAlt(0, dec), 2),
dayLengthHoursAt40N: rnd(dayHrs(dec), 1), dayLengthTrend: trend(dec),
viewMode: st.view, timeSpeed: st.speed,
rotationPaused: st.rotP, orbitPaused: st.orbP, showGuides: st.guides
};
};
const sync = (r) => { if (bridge && typeof bridge.syncState === 'function') bridge.syncState(snap(), r); };
const emit = (k, s) => { if (bridge && typeof bridge.emitMilestone === 'function') bridge.emitMilestone(k, s, snap()); };
const updateLabels = () => {
if (!lblEl || !lblObj) return;
const t = st.tilt.toFixed(2), p = (90 - st.tilt).toFixed(2);
lblEl.axis.textContent = '地轴 ' + t + '°';
lblEl.eq.textContent = '赤道 0°';
lblEl.tN.textContent = '北回归线 ' + t + '°N';
lblEl.tS.textContent = '南回归线 ' + t + '°S';
lblEl.pN.textContent = '北极圈 ' + p + '°N';
lblEl.pS.textContent = '南极圈 ' + p + '°S';
const g = st.guides, det = g && st.view !== 'global';
for (const k of ['axis','term','sun']) lblObj[k].visible = g;
for (const k of ['eq','tN','tS','pN','pS','sub']) lblObj[k].visible = det;
};
const updateUi = () => {
const dec = declDeg(st.tilt, st.orb), s = seasonFor(st.orb);
$('readout-tilt').textContent = st.tilt.toFixed(2) + '°';
$('readout-orbit').textContent = s.label + ' · ' + dateFor(st.orb);
$('readout-speed').textContent = st.speed.toFixed(2) + '×';
$('readout-declination').textContent = fmtDec(dec);
$('readout-altitude-tropic').textContent = noonAlt(st.tilt, dec).toFixed(1) + '°';
$('readout-altitude-equator').textContent = noonAlt(0, dec).toFixed(1) + '°';
$('readout-daylength').textContent = trend(dec) + ' · 约 ' + dayHrs(dec).toFixed(1) + ' 小时';
$('readout-view').textContent = VIEW_NAMES[st.view] || st.view;
$('btn-toggle-rotation').textContent = st.rotP ? '自转：暂停' : '自转：运行中';
$('btn-toggle-orbit').textContent = st.orbP ? '公转：暂停' : '公转：运行中';
const bg = $('btn-toggle-guides');
bg.textContent = st.guides ? '辅助线：显示' : '辅助线：隐藏';
bg.classList.toggle('active', st.guides);
$('orbit-slider').value = String(M.round(norm(st.orb)));
$('tilt-slider').value = String(st.tilt);
$('speed-slider').value = String(st.speed);
for (const k of ['global', 'terminator', 'north']) $('view-' + k).classList.toggle('active', st.view === k);
for (const se of SEASONS) $('season-' + se[0]).classList.toggle('active', s.exact && s.k === se[0]);
updateLabels();
};
const fallback = (msg) => {
st.ready = false;
document.body.dataset.earthState = 'fallback';
$('earth-status').textContent = 'WebGL 不可用';
if (msg) $('earth-fallback-message').textContent = msg;
$('earth-fallback').style.display = 'flex';
};
const h3 = (x, y, z) => { const n = M.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - M.floor(n); };
const n3 = (x, y, z) => {
const ix = M.floor(x), iy = M.floor(y), iz = M.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
const u = fx*fx*(3-2*fx), v = fy*fy*(3-2*fy), w = fz*fz*(3-2*fz);
const l = (a, b, t) => a + (b - a) * t;
return l(
l(l(h3(ix,iy,iz),h3(ix+1,iy,iz),u),l(h3(ix,iy+1,iz),h3(ix+1,iy+1,iz),u),v),
l(l(h3(ix,iy,iz+1),h3(ix+1,iy,iz+1),u),l(h3(ix,iy+1,iz+1),h3(ix+1,iy+1,iz+1),u),v),
w
);
};
const fbm = (x, y, z, oct) => {
let v = 0, a = 0.5, f = 1;
for (let i = 0; i < oct; i += 1) { v += a * n3(x * f, y * f, z * f); f *= 2.07; a *= 0.5; }
return v;
};
const buildTextures = (T, maxAniso) => {
const W = 512, H = 256;
const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; };
const [cA, gA] = mk(), [cM, gM] = mk(), [cC, gC] = mk();
const dA = gA.createImageData(W, H), dM = gM.createImageData(W, H), dC = gC.createImageData(W, H);
const blobs = [
[-114,52,.42,.96],[-92,37,.34,.88],[-100,22,.19,.66],[-42,72,.20,.90],[-63,-12,.32,.95],[-66,-34,.22,.85],
[14,51,.27,.84],[15,19,.37,.98],[26,-15,.28,.92],[54,58,.40,.96],[98,56,.44,.97],[112,32,.35,.94],
[78,21,.23,.84],[46,26,.24,.80],[136,36,.13,.56],[116,-2,.16,.58],[134,-25,.27,.92],[0,-86,.38,1.18]
].map(([lo, la, r, w]) => [M.cos(la*DEG)*M.cos(lo*DEG), M.sin(la*DEG), M.cos(la*DEG)*M.sin(lo*DEG), r*r, w]);
for (let y = 0; y < H; y += 1) {
const lat = (0.5 - (y + 0.5) / H) * PI, al = M.abs(lat) * RAD, cl = M.cos(lat), sl = M.sin(lat);
for (let x = 0; x < W; x += 1) {
const lon = ((x + 0.5) / W - 0.5) * PI * 2, nx = cl * M.cos(lon), ny = sl, nz = cl * M.sin(lon);
let fld = 0;
for (const b of blobs) {
const dx = nx - b[0], dy = ny - b[1], dz = nz - b[2], d2 = dx*dx + dy*dy + dz*dz;
if (d2 < b[3] * 4.5) fld += b[4] * M.exp(-d2 / b[3]);
}
const nB = fbm(nx*3.1+4.2, ny*3.1-1.7, nz*3.1+2.5, 4), nD = fbm(nx*9.5-2.1, ny*9.5+3.4, nz*9.5, 2);
const ev = fld + (nB - 0.5) * 0.62 + (nD - 0.5) * 0.14 - 0.56;
const land = sm(-0.025, 0.025, ev);
const ice = ny > 0 ? sm(73, 82, al + (nB - 0.5) * 11) : sm(66, 74, al + (nB - 0.5) * 9);
const sh = sm(-0.18, 0, ev), hi = sm(0.28, 0.65, ev), pk = sm(0.58, 0.78, ev);
const ar = sm(13, 25, al) * (1 - sm(31, 44, al)) * sm(0.36, 0.66, nD);
let lR = 42 + ar*132 + hi*54, lG = 94 + ar*56 + hi*14, lB = 56 + ar*48 + hi*28;
lR += (220 - lR) * pk; lG += (228 - lG) * pk; lB += (238 - lB) * pk;
let r = 7 + sh*14 + (lR - 7 - sh*14) * land, g = 31 + sh*46 + (lG - 31 - sh*46) * land, bl = 68 + sh*56 + (lB - 68 - sh*56) * land;
r += (228 - r) * ice; g += (238 - g) * ice; bl += (248 - bl) * ice;
const cR = n3(nx*24+1.3, ny*24-2.2, nz*24+0.7) * n3(nx*52, ny*52, nz*52);
const city = land * (1 - ice) * (1 - sm(48, 62, al)) * (1 - sm(0.28, 0.48, ev)) * sm(0.26, 0.56, cR);
const sw = lon + M.sin(lat * 3.4) * 0.42 + (nB - 0.5) * 0.75;
const clA = sm(0.50, 0.76, fbm(cl*M.cos(sw)*3.8+8.1, ny*4.6-3.2, cl*M.sin(sw)*3.8+1.9, 3)) * (0.78 + 0.22*(1 - ice));
const i = (y * W + x) * 4;
dA.data[i] = clamp(M.round(r), 0, 255); dA.data[i+1] = clamp(M.round(g), 0, 255); dA.data[i+2] = clamp(M.round(bl), 0, 255); dA.data[i+3] = 255;
dM.data[i] = M.round(land * 255); dM.data[i+1] = M.round(clamp(city * 1.65, 0, 1) * 255); dM.data[i+2] = M.round(ice * 255); dM.data[i+3] = 255;
dC.data[i] = 244; dC.data[i+1] = 249; dC.data[i+2] = 255; dC.data[i+3] = M.round(clA * 225);
}
}
gA.putImageData(dA, 0, 0); gM.putImageData(dM, 0, 0); gC.putImageData(dC, 0, 0);
const toT = (c, srgb) => {
const t = new T.CanvasTexture(c);
if (srgb) t.colorSpace = T.SRGBColorSpace;
t.wrapS = T.RepeatWrapping; t.wrapT = T.ClampToEdgeWrapping; t.anisotropy = M.min(4, maxAniso);
return t;
};
return { alb: toT(cA, true), msk: toT(cM, false), cld: toT(cC, true) };
};
const radialTex = (T, stops) => {
const c = document.createElement('canvas'); c.width = c.height = 128;
const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
for (const [o, col] of stops) gr.addColorStop(o, col);
g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
return new T.CanvasTexture(c);
};
const setupThree = () => {
if (!bridge || typeof bridge.supportsWebGL !== 'function' || !bridge.supportsWebGL()) {
fallback('当前浏览器环境不支持 WebGL，3D 地球实验已降级为静态说明。请启用硬件加速或更换支持 WebGL 的浏览器。');
return false;
}
const T = window.THREE;
if (!T) { fallback('离线 3D 运行库未加载，3D 地球实验已降级为静态说明。'); return false; }
const V3=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),sph=(r,a=32,b=24)=>new T.SphereGeometry(r,a,b);
const mkM=(g,m)=>new T.Mesh(g,m),shM=(o)=>new T.ShaderMaterial(Object.assign({vertexShader:VS_WORLD},o));
const gPts=(p)=>new T.BufferGeometry().setFromPoints(p),lMat=(color,opacity)=>new T.LineBasicMaterial({color,transparent:true,opacity});
const mMat=(color,o)=>new T.MeshBasicMaterial(Object.assign({color},o));
const spr=(map,sc,op,color)=>{const s=new T.Sprite(new T.SpriteMaterial({map,color:color??0xffffff,transparent:true,opacity:op,blending:T.AdditiveBlending,depthWrite:false}));s.scale.set(sc,sc,1);return s;};
const orbitPos = (d) => V3(M.cos(d * DEG) * ORBIT_R, 0, -M.sin(d * DEG) * ORBIT_R);
const axisVec = (t) => V3(0, M.cos(t * DEG), M.sin(t * DEG));
const sphPt = (la, lo, r) => V3(r*M.cos(la*DEG)*M.cos(lo*DEG), r*M.sin(la*DEG), r*M.cos(la*DEG)*M.sin(lo*DEG));
const ring = (color, opacity, n = 96) => {
const pts = [];
for (let i = 0; i < n; i += 1) { const a = (i / n) * PI * 2; pts.push(V3(M.cos(a), 0, M.sin(a))); }
return new T.LineLoop(gPts(pts), lMat(color, opacity));
};
const setLat = (rObj, lat) => {
const la = lat * DEG, cl = M.cos(la);
rObj.visible = M.abs(cl) > 0.015;
if (!rObj.visible) return;
const rad = EARTH_R * 1.012 * cl;
rObj.position.y = EARTH_R * 1.012 * M.sin(la);
rObj.scale.set(rad, 1, rad);
};
const addLbl = (id, text, cls, parent) => {
const el = document.createElement('span');
el.id = id; el.textContent = text; el.className = 'earth-label ' + cls;
const obj = new T.CSS2DObject(el);
parent.add(obj);
return { el, obj };
};
const vp = $('space-viewport');
const w = vp.clientWidth || 520, h = vp.clientHeight || 520;
let renderer;
try { renderer = new T.WebGLRenderer({ antialias: true, alpha: false }); }
catch { fallback('当前浏览器环境无法创建 WebGL 上下文，3D 地球实验已降级为静态说明。'); return false; }
renderer.setPixelRatio(M.min(window.devicePixelRatio || 1, 2));
renderer.setSize(w, h, false);
renderer.domElement.id = 'earth-canvas';
vp.insertBefore(renderer.domElement, vp.firstChild);
const lblR = new T.CSS2DRenderer();
lblR.setSize(w, h);
lblR.domElement.id = 'earth-labels';
vp.appendChild(lblR.domElement);
const scene = new T.Scene();
scene.background = new T.Color(st.theme === 'light' ? '#071020' : '#040812');
const camera = new T.PerspectiveCamera(44, w / h, 0.1, 220);
const controls = new T.OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 1.7, maxDistance: 36, rotateSpeed: 0.7, zoomSpeed: 0.85 });
const VS_WORLD = 'varying vec2 vUv;varying vec3 vP,vN,vW;void main(){vUv=uv;vP=normalize(position);vN=normalize(mat3(modelMatrix)*normal);vec4 wp=modelMatrix*vec4(position,1.);vW=wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}';
const skyUni = { uTone: { value: st.theme === 'light' ? 1 : 0 } };
scene.add(mkM(sph(96,24,16), shM({side:T.BackSide,depthWrite:false,uniforms:skyUni,
fragmentShader:'uniform float uTone;varying vec3 vP;void main(){float b=exp(-abs(vP.y)*4.2);vec3 z=mix(vec3(.012,.022,.052),vec3(.024,.044,.088),uTone);vec3 e=mix(vec3(.036,.068,.135),vec3(.055,.095,.175),uTone);gl_FragColor=vec4(mix(z,e,b),1.);}'
})));
const starTex = radialTex(T, [[0,'rgba(255,255,255,1)'],[.24,'rgba(235,244,255,.85)'],[.58,'rgba(170,205,255,.18)'],[1,'rgba(0,0,0,0)']]);
let seed = 20270101;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const pal = [[1,.94,.82],[.95,.97,1],[.76,.88,1],[1,.84,.68]];
for (const [cnt, sz, r0, rs, op] of [[140, 0.52, 34, 34, 0.92], [520, 0.25, 30, 42, 0.72]]) {
const pos = [], col = [];
for (let i = 0; i < cnt; i += 1) {
const r = r0 + rand() * rs, th = rand() * PI * 2, ph = M.acos(2 * rand() - 1);
pos.push(r*M.sin(ph)*M.cos(th), r*M.cos(ph)*0.76, r*M.sin(ph)*M.sin(th));
const c = pal[M.floor(rand() * 4)], br = 0.55 + rand() * 0.45;
col.push(c[0]*br, c[1]*br, c[2]*br);
}
const g = new T.BufferGeometry();
g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
scene.add(new T.Points(g, new T.PointsMaterial({ map: starTex, size: sz, sizeAttenuation: true, vertexColors: true, transparent:true,opacity: op, blending:T.AdditiveBlending, depthWrite:false })));
}
const sunUni = { uTime: { value: 0 } };
scene.add(mkM(sph(SUN_R,40,32), shM({uniforms:sunUni,
fragmentShader:'uniform float uTime;varying vec3 vP,vN,vW;float h(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vW);float t=uTime*.28,g=n3(vP*5.2+vec3(t,-t*.6,t*.4))*.6+n3(vP*11.5-vec3(t*.8,t*.5,0.))*.4;vec3 core=mix(vec3(1.,.68,.2),vec3(1.,.97,.82),smoothstep(.28,.82,g));gl_FragColor=vec4(mix(vec3(.95,.34,.05),core,pow(clamp(dot(N,V),0.,1.),.52))*(1.02+.12*g),1.);}'
})));
const coronaTex = radialTex(T, [[0,'rgba(255,244,205,.95)'],[.24,'rgba(255,192,84,.56)'],[.54,'rgba(255,126,38,.16)'],[1,'rgba(255,80,10,0)']]);
scene.add(spr(coronaTex, SUN_R * 3.5, 0.9), spr(coronaTex, SUN_R * 5.8, 0.45));
const sunLbl = addLbl('earth-sun-label', '太阳', 'el-sun', scene);
sunLbl.obj.position.set(0, SUN_R + 0.52, 0);
const disc = new T.Mesh(new T.RingGeometry(ORBIT_R - 0.52, ORBIT_R + 0.52, 96), mMat(0x5c90cc, { transparent:true,opacity: 0.045, side: T.DoubleSide, depthWrite:false }));
disc.rotation.x = -PI / 2;
const orbRing = ring(0x6390c4, 0.52, 160);
orbRing.scale.set(ORBIT_R, 1, ORBIT_R);
const tPts = [];
for (let m = 0; m < 12; m += 1) {
const ma = m * 30 * DEG, d = m % 3 === 0 ? 0.36 : 0.18;
tPts.push(V3(M.cos(ma)*(ORBIT_R-d), 0, -M.sin(ma)*(ORBIT_R-d)), V3(M.cos(ma)*(ORBIT_R+d), 0, -M.sin(ma)*(ORBIT_R+d)));
}
const ticks = new T.LineSegments(gPts(tPts), lMat(0x7aa6db, 0.42));
scene.add(disc, orbRing, ticks);
const seasonLbls = SEASONS.map(([k, a, n, , col]) => {
const p = orbitPos(a), node = new T.Mesh(sph(0.08, 12, 10), mMat(col));
const halo = spr(starTex, 0.55, 0.72, col);
node.position.copy(p); halo.position.copy(p);
scene.add(node, halo);
const l = addLbl('earth-season-' + k + '-label', n, 'el-season', scene);
l.obj.position.set(p.x, 0.38, p.z);
return l.obj;
});
const earthG = new T.Group();
scene.add(earthG);
const tex = buildTextures(T, renderer.capabilities.getMaxAnisotropy());
const sunDir = { value: V3(0, 0, 1) };
const earthM = mkM(sph(EARTH_R,64,48), shM({uniforms:{uMap:{value:tex.alb},uMask:{value:tex.msk},uSun:sunDir},
fragmentShader:'uniform sampler2D uMap,uMask;uniform vec3 uSun;varying vec2 vUv;varying vec3 vN,vW;void main(){vec3 N=normalize(vN),L=normalize(uSun),V=normalize(cameraPosition-vW),c=texture2D(uMap,vUv).rgb,m=texture2D(uMask,vUv).rgb;float ndl=dot(N,L),day=smoothstep(-.08,.14,ndl);vec3 lit=c*(vec3(.032,.048,.092)+vec3(1.14,1.06,.96)*pow(max(ndl,0.),.88)*day);float spec=pow(max(dot(N,normalize(L+V)),0.),42.)*(1.-m.r)*(1.-m.b)*smoothstep(0.,.25,ndl);lit+=vec3(1.,.94,.82)*spec*.72;float term=exp(-pow((ndl+.015)*8.5,2.));lit+=vec3(.96,.4,.14)*term*(.26+.1*m.r);lit+=vec3(1.,.76,.38)*m.g*smoothstep(.05,-.18,ndl)*.88;lit+=vec3(.32,.64,1.)*pow(1.-max(dot(N,V),0.),3.2)*smoothstep(-.18,.38,ndl)*.45;gl_FragColor=vec4(lit,1.);}'
}));
earthM.rotation.y = 2.0;
const cloudM = mkM(sph(EARTH_R*1.016,48,36), shM({transparent:true,depthWrite:false,uniforms:{uCloud:{value:tex.cld},uSun:sunDir},
fragmentShader:'uniform sampler2D uCloud;uniform vec3 uSun;varying vec2 vUv;varying vec3 vN;void main(){vec4 cl=texture2D(uCloud,vUv);float ndl=dot(normalize(vN),normalize(uSun)),term=exp(-pow((ndl+.02)*8.,2.));vec3 col=mix(vec3(.05,.08,.16),vec3(.98,.99,1.),smoothstep(-.12,.24,ndl))+vec3(.92,.46,.2)*term*.26;gl_FragColor=vec4(col,cl.a*.8);}'
}));
cloudM.rotation.y = 1.2;
const atmoM = mkM(sph(EARTH_R*1.095,48,36), shM({side:T.BackSide,transparent:true,blending:T.AdditiveBlending,depthWrite:false,uniforms:{uSun:sunDir},
fragmentShader:'uniform vec3 uSun;varying vec3 vN,vW;void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vW),L=normalize(uSun);float e=pow(clamp(dot(-N,V),0.,1.),2.4),s=.14+.86*smoothstep(-.32,.48,dot(N,L));gl_FragColor=vec4(vec3(.28,.66,1.),e*s*.88);}'
}));
earthG.add(earthM, cloudM, atmoM);
const eGuides = new T.Group();
earthG.add(eGuides);
eGuides.add(new T.Line(gPts([V3(0, -AXIS_LEN, 0), V3(0, AXIS_LEN, 0)]), lMat(0xffc266, 0.85)));
const tipM = new T.Mesh(new T.ConeGeometry(0.048, 0.16, 12), mMat(0xffc266));
tipM.position.set(0, AXIS_LEN + 0.04, 0);
const eqR = ring(0x8ed0ff, 0.7), tNR = ring(0xffc266, 0.82), tSR = ring(0xffc266, 0.82), pNR = ring(0x6ee7d8, 0.72), pSR = ring(0x6ee7d8, 0.72);
eGuides.add(tipM, eqR, tNR, tSR, pNR, pSR);
const sGuides = new T.Group();
scene.add(sGuides);
const rayPts = [], aGeo = new T.ConeGeometry(0.036, 0.11, 10), aMat = mMat(0xffd27a, { transparent:true,opacity: 0.65 });
for (const [rx, ry] of [[0,0],[0,.46],[0,-.46],[.44,.22],[-.44,-.22]]) {
const hz = M.sqrt(M.max(0.05, EARTH_R*EARTH_R - rx*rx - ry*ry)) + 0.18;
rayPts.push(V3(rx, ry, EARTH_R + 1.55), V3(rx, ry, hz));
const cone = new T.Mesh(aGeo, aMat);
cone.rotation.x = -PI / 2; cone.position.set(rx, ry, hz);
sGuides.add(cone);
}
const rayMat = lMat(0xffd27a, 0.42);
sGuides.add(new T.LineSegments(gPts(rayPts), rayMat));
for (const [sc, col, op] of [[0.11, 0xffe082, 0.95], [0.19, 0xffa938, 0.55]]) {
const tr = ring(col, op, 48);
tr.rotation.x = PI / 2; tr.scale.set(sc, 1, sc); tr.position.set(0, 0, EARTH_R * 1.018);
sGuides.add(tr);
}
const tDot = new T.Mesh(sph(0.036, 12, 10), mMat(0xfff3c4));
tDot.position.set(0, 0, EARTH_R * 1.016);
sGuides.add(tDot, new T.Line(gPts([V3(0,0,EARTH_R*1.016), V3(0,0,EARTH_R*1.24)]), lMat(0xffe082, 0.85)));
const lAxis = addLbl('earth-axis-label', '地轴 23.44°', 'el-axis', earthG);
lAxis.obj.position.set(0, AXIS_LEN + 0.15, 0);
const lEq = addLbl('earth-equator-label', '赤道 0°', 'el-eq', earthG);
const lTN = addLbl('earth-tropic-n-label', '北回归线 23.44°N', 'el-tropic', earthG);
const lTS = addLbl('earth-tropic-s-label', '南回归线 23.44°S', 'el-tropic', earthG);
const lPN = addLbl('earth-polar-n-label', '北极圈 66.56°N', 'el-polar', earthG);
const lPS = addLbl('earth-polar-s-label', '南极圈 66.56°S', 'el-polar', earthG);
const lTerm = addLbl('earth-terminator-label', '晨昏线', 'el-term', earthG);
const lSub = addLbl('earth-subsolar-label', '太阳直射点', 'el-sun', sGuides);
lSub.obj.position.set(0, 0.14, EARTH_R * 1.26);
lblEl = { axis: lAxis.el, eq: lEq.el, tN: lTN.el, tS: lTS.el, pN: lPN.el, pS: lPS.el, term: lTerm.el };
lblObj = { axis: lAxis.obj, eq: lEq.obj, tN: lTN.obj, tS: lTS.obj, pN: lPN.obj, pS: lPS.obj, term: lTerm.obj, sun: sunLbl.obj, sub: lSub.obj };
const posTerm = () => {
const sd = V3().sub(earthG.position).normalize(), tr = st.tilt * DEG;
const lx = sd.x, lz = -sd.y * M.sin(tr) + sd.z * M.cos(tr);
const tx = -lz, tz = lx, len = M.hypot(tx, tz) || 1;
lTerm.obj.position.set((tx / len) * EARTH_R * 1.18, 0.05, (tz / len) * EARTH_R * 1.18);
};
const updateTilt = () => {
earthG.rotation.x = st.tilt * DEG;
setLat(eqR, 0); setLat(tNR, st.tilt); setLat(tSR, -st.tilt);
setLat(pNR, 90 - st.tilt); setLat(pSR, -(90 - st.tilt));
const lr = EARTH_R * 1.16;
lEq.obj.position.copy(sphPt(0, 18, lr));
lTN.obj.position.copy(sphPt(st.tilt, 52, lr)); lTS.obj.position.copy(sphPt(-st.tilt, -52, lr));
lPN.obj.position.copy(sphPt(90 - st.tilt, 104, lr)); lPS.obj.position.copy(sphPt(-(90 - st.tilt), -104, lr));
posTerm();
};
const updateGuides = () => {
eGuides.visible = sGuides.visible = ticks.visible = st.guides;
const det = st.view !== 'global';
rayMat.opacity = det ? 0.52 : 0.28; aMat.opacity = det ? 0.78 : 0.45;
updateLabels();
};
const updateSeasons = () => {
for (let i = 0; i < 4; i += 1) {
const df = M.abs(((norm(st.orb) - SEASONS[i][1] + 540) % 360) - 180);
seasonLbls[i].visible = st.guides && df > 12;
}
};
const anim = { on: false, t: 0, dur: 0.58, fP: V3(), tP: V3(), fT: V3(), tT: V3(), fU: V3(), tU: V3() };
controls.addEventListener('start', () => { anim.on = false; st.dragged = true; });
const prevPos = orbitPos(st.orb);
earthG.position.copy(prevPos);
const poseFor = (mode) => {
const ep = earthG.position, pos = V3(), tar = V3(), up = V3(0, 1, 0);
const asp = M.max(0.5, camera.aspect || 1);
const tanV = M.tan((camera.fov * DEG) / 2), tanH = tanV * asp;
if (mode === 'terminator') {
tar.copy(ep);
const sd = V3().sub(ep).normalize(), side = V3().crossVectors(sd, axisVec(st.tilt));
if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
const k = M.max(1.0, 2.2 / (tanH * 3.5));
pos.copy(ep).addScaledVector(side.normalize(), 3.45 * k).addScaledVector(sd, 0.55 * k);
pos.y += 0.8 * k;
} else if (mode === 'north') {
tar.copy(ep); up.set(0, 0, -1);
const k = M.max(1.0, 1.9 / (tanH * 3.6));
pos.copy(ep).addScaledVector(axisVec(st.tilt), 3.75 * k);
} else {
const ur = ep.clone().normalize(), ut = V3(-ur.z, 0, ur.x);
const fitDist = M.max(5.6 / tanV, 8.9 / tanH);
const dir = V3().addScaledVector(ut, 0.78).addScaledVector(ur, 0.42).add(V3(0, 0.46, 0)).normalize();
tar.copy(ep).multiplyScalar(0.16);
tar.y = -0.1;
pos.copy(tar).addScaledVector(dir, fitDist);
}
return { pos, tar, up };
};
const applyView = (mode, immediate) => {
st.follow = mode !== 'global';
st.dragged = false;
const p = poseFor(mode);
if (immediate) {
anim.on = false; camera.up.copy(p.up); camera.position.copy(p.pos); controls.target.copy(p.tar); controls.update();
} else {
anim.fP.copy(camera.position); anim.tP.copy(p.pos);
anim.fT.copy(controls.target); anim.tT.copy(p.tar);
anim.fU.copy(camera.up); anim.tU.copy(p.up);
anim.t = 0; anim.on = true;
}
prevPos.copy(earthG.position);
updateGuides();
};
const syncEarth = () => {
const nxt = orbitPos(st.orb), d = nxt.clone().sub(prevPos);
if (st.follow && d.lengthSq() > 0) {
camera.position.add(d); controls.target.add(d);
if (anim.on) { anim.fP.add(d); anim.tP.add(d); anim.fT.add(d); anim.tT.add(d); }
}
earthG.position.copy(nxt); prevPos.copy(nxt);
sunDir.value.copy(nxt).multiplyScalar(-1).normalize();
sGuides.position.copy(nxt); sGuides.lookAt(0, 0, 0);
posTerm(); updateSeasons();
};
const resize = () => {
const nw = vp.clientWidth, nh = vp.clientHeight;
if (!(nw > 0 && nh > 0)) return;
renderer.setSize(nw, nh, false); lblR.setSize(nw, nh);
camera.aspect = nw / nh; camera.updateProjectionMatrix();
if (!st.dragged) applyView(st.view, true);
renderer.render(scene, camera); lblR.render(scene, camera);
};
if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(vp);
else window.addEventListener('resize', resize);
renderer.domElement.addEventListener('webglcontextlost', (e) => {
e.preventDefault(); st.lost = true;
fallback('WebGL 上下文已丢失，3D 地球实验已降级为静态说明。请刷新页面或启用硬件加速。');
}, false);
ctx3 = { scene, skyUni, applyView, updateTilt, updateGuides, syncEarth };
updateTilt(); syncEarth(); applyView('global', true); updateUi();
renderer.render(scene, camera); lblR.render(scene, camera);
st.ready = true;
document.body.dataset.earthState = 'ready';
$('earth-status').textContent = '3D 就绪';
const loop = () => {
if (st.lost || !st.ready) return;
requestAnimationFrame(loop);
const now = performance.now(), dt = M.max(0, M.min(0.05, (now - lastT) / 1000));
lastT = now; sunUni.uTime.value += dt;
if (!st.orbP) {
st.orb = norm(st.orb + dt * 4 * st.speed);
const b = M.floor(st.orb / 15);
if (b !== st.bucket) { st.bucket = b; sync('orbit_auto'); }
}
if (!st.rotP) { earthM.rotation.y += dt * 0.34 * st.speed; cloudM.rotation.y += dt * 0.40 * st.speed; }
syncEarth();
if (anim.on) {
anim.t = M.min(1, anim.t + dt / anim.dur);
const e = 1 - (1 - anim.t) ** 3;
camera.position.lerpVectors(anim.fP, anim.tP, e);
controls.target.lerpVectors(anim.fT, anim.tT, e);
camera.up.lerpVectors(anim.fU, anim.tU, e).normalize();
if (anim.t >= 1) anim.on = false;
}
controls.update(); renderer.render(scene, camera); lblR.render(scene, camera);
if (now - lastUi > 120) { lastUi = now; updateUi(); }
};
lastT = performance.now();
requestAnimationFrame(loop);
return true;
};
const setOrb = (deg, reason) => {
st.orb = norm(deg); st.bucket = M.floor(st.orb / 15);
if (ctx3) ctx3.syncEarth();
updateUi(); sync(reason);
};
on('tilt-slider', 'input', () => {
const v = clamp(parseFloat($('tilt-slider').value), 0, 45);
if (!isFinite(v)) return;
st.tilt = v; if (ctx3) ctx3.updateTilt(); updateUi(); sync('tilt_change');
});
on('orbit-slider', 'input', () => {
const v = clamp(parseFloat($('orbit-slider').value), 0, 360);
if (isFinite(v)) setOrb(v, 'orbit_angle');
});
on('speed-slider', 'input', () => {
const v = clamp(parseFloat($('speed-slider').value), 0.25, 4);
if (!isFinite(v)) return;
st.speed = v; updateUi(); sync('speed_change');
});
for (const [k, a] of SEASONS) on('season-' + k, 'click', () => setOrb(a, 'season_' + k));
on('btn-toggle-rotation', 'click', () => { st.rotP = !st.rotP; updateUi(); sync('toggle_rotation'); });
on('btn-toggle-orbit', 'click', () => { st.orbP = !st.orbP; st.bucket = M.floor(norm(st.orb) / 15); updateUi(); sync('toggle_orbit'); });
on('btn-toggle-guides', 'click', () => { st.guides = !st.guides; if (ctx3) ctx3.updateGuides(); updateUi(); sync('toggle_guides'); });
for (const m of ['global', 'terminator', 'north']) {
on('view-' + m, 'click', () => { st.view = m; if (ctx3) ctx3.applyView(m, false); updateUi(); sync('view_mode'); });
}
on('btn-reset-view', 'click', () => { if (ctx3) ctx3.applyView(st.view, false); updateUi(); sync('reset_view'); });
on('btn-checkpoint', 'click', () => emit('checkpoint', '已完成倾角对比检查点：当前倾角 ' + st.tilt.toFixed(2) + '°，节气 ' + seasonFor(st.orb).label + '。请结合太阳直射点与昼夜长短给出下一步引导。'));
on('btn-stuck', 'click', () => emit('stuck', '用户在地球公转 3D 实验卡住：地轴倾角 ' + st.tilt.toFixed(2) + '°，当前节气 ' + seasonFor(st.orb).label + '。请结合画面给出苏格拉底式点拨。'));
document.body.dataset.earthTheme = st.theme;
if (bridge && typeof bridge.onThemeChange === 'function') {
bridge.onThemeChange((t) => {
st.theme = t; document.body.dataset.earthTheme = t;
if (ctx3) {
ctx3.scene.background = new window.THREE.Color(t === 'light' ? '#071020' : '#040812');
ctx3.skyUni.uTone.value = t === 'light' ? 1 : 0;
}
});
}
updateUi();
if (!setupThree()) { sync('webgl_unavailable'); return; }
sync('init');
})();
</script>
</body>
</html>`;
