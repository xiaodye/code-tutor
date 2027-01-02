import { LearningSessionSchema, SessionDetailResponseSchema } from '@warm-tutor/shared';
import { getCurrentSystemPrompt, getCurrentTools } from '@earendil-works/pi-ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

const MODEL_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  apiKey: 'sk-3d-validation-test',
};

const THREE_VALID_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <style>
    body { margin: 0; background: #0b1220; color: #e8eefc; }
    .ct-card { background: #111a2e; }
  </style>
</head>
<body data-three-lab-marker="three-valid">
  <div id="app" class="ct-card">3D Interactive Lab Ready</div>
  <canvas id="canvas"></canvas>
  <script>
    (function () {
      if (!window.TutorBridge || !window.TutorBridge.supportsWebGL()) {
        document.getElementById('app').textContent = 'WebGL unavailable';
        return;
      }
      var scene = new THREE.Scene();
      var camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 100);
      var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('canvas') });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      var controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      var labelRenderer = new THREE.CSS2DRenderer();
      var labelElement = document.createElement('span');
      labelElement.textContent = '地轴 23.44°';
      var label = new THREE.CSS2DObject(labelElement);
      scene.add(label);
      var textureCanvas = document.createElement('canvas');
      var texture = new THREE.CanvasTexture(textureCanvas);
      var material = new THREE.MeshBasicMaterial({ map: texture });
      scene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), material));
      window.TutorBridge.onThemeChange(function (theme) {
        scene.background = new THREE.Color(theme === 'light' ? '#eef2f7' : '#131417');
        labelRenderer.render(scene, camera);
      });
    })();
  </script>
</body>
</html>`;

const INVALID_EXTERNAL_ESM_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<body>
  <div id="app">External ESM Lab</div>
  <script type="module">
    import * as THREE from "https://cdn.example.com/three.module.js";
    import{a}from"https://cdn.example.com/compact-named.js";
    import*as T from"https://cdn.example.com/compact-star.js";
    export{a}from"https://cdn.example.com/compact-export.js";
    const scene = new THREE.Scene();
  </script>
  <script>
    import("https://cdn.example.com/extra-three.js").then(function () {});
    import('//cdn.example.com/protocol-relative.js').then(function () {});
  </script>
  <script>
    // 示例说明，不应被误判：import x from "https://cdn.example.com/comment-example.js"
    var example = 'import x from "https://cdn.example.com/string-example.js"';
    console.log(example);
  </script>
</body>
</html>`;

const REQUIRED_3D_PROMPT_PHRASES = [
  '能用 Canvas 2D / SVG / Chart.js 讲清',
  'window.THREE',
  'THREE.OrbitControls',
  'THREE.CSS2DRenderer',
  'THREE.CSS2DObject',
  'THREE.CanvasTexture',
  'ResizeObserver',
  'Math.min(window.devicePixelRatio || 1, 2)',
  'supportsWebGL',
  'webglcontextlost',
  '深空',
  '--ct-*',
  'syncState',
  'base64',
  '径向渐变',
  '方块',
  '环境光',
  '主光源',
  '视口优先',
];

describe('3D interactive labs: ESM import validation & prompt orchestration', () => {
  const createdSessionIds: string[] = [];

  async function createSession(
    ctx: ReturnType<typeof createIntegrationTestContext>,
    title: string,
  ) {
    const res = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, modelProvider: 'deepseek', modelName: 'deepseek-chat' }),
    });
    const session = LearningSessionSchema.parse(await res.json());
    createdSessionIds.push(session.id);
    return session;
  }

  beforeAll(async () => {
    const initCtx = createIntegrationTestContext([], { defaultAuth: true });
    await runMigrations(initCtx.database);
    await initCtx.cleanup();
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      const cleanCtx = createIntegrationTestContext([], { defaultAuth: true });
      await cleanCtx.database.pool.query(
        'DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])',
        [createdSessionIds],
      );
      await cleanCtx.cleanup();
    }
  });

  it('returns external ESM diagnostics to the main agent, then saves only the corrected candidate in the same turn', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-3d-esm',
              name: 'create_interactive_lab',
              arguments: {
                title: '地球公转 3D 实验',
                objective: '理解黄赤交角与四季成因',
                prompt: '使用三维视角展示太阳与地球，允许调节地轴倾角与公转角度',
                html: INVALID_EXTERNAL_ESM_HTML,
              },
            },
          ],
        },
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-3d-esm-fixed',
              name: 'create_interactive_lab',
              arguments: {
                title: '地球公转 3D 实验',
                objective: '理解黄赤交角与四季成因',
                prompt: '使用三维视角展示太阳与地球，允许调节地轴倾角与公转角度',
                html: THREE_VALID_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '3D 课件已生成。' },
        { scene: 'tutor', text: '这是一个基于当前课件元数据的后续回答。' },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '3D 外链 ESM 拦截测试');
      const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '讲讲地球公转与四季', modelConfig: MODEL_CONFIG }),
      });
      expect(turnRes.status).toBe(200);
      await turnRes.text();

      const tutorCalls = ctx.fakeLlm.requests.filter((r) => r.scene === 'tutor');
      expect(tutorCalls).toHaveLength(3);

      // 同一主 Agent 回合内，第二次调用能看到先前候选与校验诊断
      const retryMessages = tutorCalls[1]?.context.messages ?? [];
      expect(JSON.stringify(retryMessages)).toContain('External ESM Lab');
      const retryDiagnostics = JSON.stringify(retryMessages.filter((m) => m.role === 'toolResult'));
      expect(retryDiagnostics).toContain('https://cdn.example.com/three.module.js');
      expect(retryDiagnostics).toContain('https://cdn.example.com/extra-three.js');
      expect(retryDiagnostics).toContain('https://cdn.example.com/compact-named.js');
      expect(retryDiagnostics).toContain('https://cdn.example.com/compact-star.js');
      expect(retryDiagnostics).toContain('https://cdn.example.com/compact-export.js');
      expect(retryDiagnostics).toContain('//cdn.example.com/protocol-relative.js');
      expect(retryDiagnostics).not.toContain('comment-example.js');
      expect(retryDiagnostics).not.toContain('string-example.js');
      expect(retryDiagnostics).toContain('window.THREE');
      expect(retryDiagnostics).toContain('OrbitControls');
      expect(retryDiagnostics).toContain('CSS2DRenderer');
      expect(retryDiagnostics).toContain('CSS2DObject');
      expect(ctx.fakeLlm.requests.filter((r) => r.scene === 'lab_generate')).toHaveLength(0);

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.status).toBe('ready');
      expect(detail.labs[0]?.html).toContain('data-three-lab-marker="three-valid"');
      expect(detail.labs[0]?.html).not.toContain('cdn.example.com');

      // 后续普通教学回合不携带完整 HTML 源码
      const followUpRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '继续讲解地轴倾角', modelConfig: MODEL_CONFIG }),
      });
      await followUpRes.text();
      const followUpCall = ctx.fakeLlm.requests.at(-1);
      const serializedFollowUp = JSON.stringify(followUpCall?.context.messages ?? []);
      expect(serializedFollowUp).not.toContain('data-three-lab-marker');
      expect(serializedFollowUp).not.toContain('new THREE.Scene');
      expect(serializedFollowUp).toContain(detail.labs[0]!.id);
    } finally {
      await ctx.cleanup();
    }
  });

  it('loads the 3D visual and teaching specs into the single tutor system prompt and saves a valid Three.js lab', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-3d-gen',
              name: 'create_interactive_lab',
              arguments: {
                title: '三维向量叉积',
                objective: '用立体视角理解叉积方向',
                prompt: '使用 window.THREE 展示三维向量与叉积，支持 OrbitControls 与视角重置',
                html: THREE_VALID_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '已生成三维向量课件。' },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '3D 提示词与创建链路测试');
      const genRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '做一个三维向量叉积课件', modelConfig: MODEL_CONFIG }),
      });
      expect(genRes.status).toBe(200);
      await genRes.text();

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.status).toBe('ready');
      expect(detail.labs[0]?.html).toContain('data-three-lab-marker="three-valid"');
      expect(ctx.fakeLlm.requests.filter((r) => r.scene !== 'tutor')).toHaveLength(0);

      const tutorCall = ctx.fakeLlm.requests.find((r) => r.scene === 'tutor');
      expect(tutorCall).toBeTruthy();
      const tutorSystemPrompt = getCurrentSystemPrompt(tutorCall?.context.messages ?? []);
      for (const phrase of REQUIRED_3D_PROMPT_PHRASES) {
        expect(tutorSystemPrompt, `tutor system prompt missing: ${phrase}`).toContain(phrase);
      }
      expect(tutorSystemPrompt).toContain('重置视角');
      expect(tutorSystemPrompt).toContain('2D');
      const toolSchemas = JSON.stringify(getCurrentTools(tutorCall?.context.messages ?? []));
      expect(toolSchemas).toContain('create_interactive_lab');
      expect(toolSchemas).toContain('"html"');
    } finally {
      await ctx.cleanup();
    }
  });
});
