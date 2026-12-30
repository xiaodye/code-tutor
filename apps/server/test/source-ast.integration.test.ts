import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  LearningSessionSchema,
  SourceFileContentSchema,
  SourceSymbolsResponseSchema,
  SourceWorkspaceSchema,
  TutorSseEnvelopeSchema,
  type TutorSseEnvelope,
} from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseFrames(raw: string): TutorSseEnvelope[] {
  const blocks = raw.split(/\n\n+/).filter((b) => b.trim().length > 0);
  const events: TutorSseEnvelope[] = [];
  for (const block of blocks) {
    const dataLine = block.split('\n').find((line) => line.startsWith('data:'));
    if (!dataLine) continue;
    events.push(TutorSseEnvelopeSchema.parse(JSON.parse(dataLine.slice(5).trim())));
  }
  return events;
}

describe('Issue 08: Local source mount, path traversal protection, .gitignore filtering & Redis-cached AST outline', () => {
  let tempRoot = '';
  let outsideSecretDir = '';
  const createdWorkspaceIds: string[] = [];
  const createdSessionIds: string[] = [];

  const ctx = createIntegrationTestContext([
    // Agent turn step 1: calls list_source_tree & get_file_symbols
    {
      chunks: [
        {
          type: 'tool_call',
          id: 'tc-src-1',
          name: 'list_source_tree',
          arguments: {},
        },
        {
          type: 'tool_call',
          id: 'tc-src-2',
          name: 'get_file_symbols',
          arguments: { path: 'src/dijkstra.ts' },
        },
        { type: 'done' },
      ],
    },
    // Agent turn step 2: calls read_source_lines on relaxEdge
    {
      chunks: [
        {
          type: 'tool_call',
          id: 'tc-src-3',
          name: 'read_source_lines',
          arguments: { path: 'src/dijkstra.ts', startLine: 1, endLine: 20 },
        },
        { type: 'done' },
      ],
    },
    // Agent turn step 3: produces grounded Socratic response with clickable citation
    {
      chunks: [
        {
          type: 'text_delta',
          text: '请重点查看 [src/dijkstra.ts:6-12] 的 `relaxEdge` 实现，你觉得负权边会破坏哪一行假设？',
        },
        { type: 'done' },
      ],
    },
  ]);

  beforeAll(async () => {
    await ensureSchema(ctx.database.pool);
    tempRoot = await mkdtemp(join(tmpdir(), 'codetutor-src-fixture-'));
    outsideSecretDir = await mkdtemp(join(tmpdir(), 'codetutor-outside-secret-'));

    await writeFile(join(outsideSecretDir, 'secret.txt'), 'TOP_SECRET_OUTSIDE_ROOT', 'utf8');
    await writeFile(join(tempRoot, '.gitignore'), 'ignored.log\nsecret-dir/\n', 'utf8');
    await writeFile(join(tempRoot, 'ignored.log'), 'should not appear in tree', 'utf8');
    await mkdir(join(tempRoot, 'secret-dir'), { recursive: true });
    await writeFile(join(tempRoot, 'secret-dir', 'leak.ts'), 'export const hidden = true;', 'utf8');
    await mkdir(join(tempRoot, 'src'), { recursive: true });
    await writeFile(
      join(tempRoot, 'src', 'dijkstra.ts'),
      [
        'export interface GraphEdge {',
        '  to: string;',
        '  weight: number;',
        '}',
        '',
        'export function relaxEdge(distU: number, weight: number, distV: number): number {',
        '  const candidate = distU + weight;',
        '  return candidate < distV ? candidate : distV;',
        '}',
        '',
        'export class MinPriorityQueue {',
        '  push(item: number): void {',
        '    void item;',
        '  }',
        '}',
      ].join('\n'),
      'utf8',
    );
    await writeFile(join(tempRoot, 'README.md'), '# Graph Lab\n\n## Edge Relaxation\n', 'utf8');
    await writeFile(
      join(tempRoot, 'binary.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]),
    );
    // Symlink inside workspace pointing outside root (must be blocked!)
    await symlink(join(outsideSecretDir, 'secret.txt'), join(tempRoot, 'escape-link.txt'));
  });

  afterAll(async () => {
    if (createdWorkspaceIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM source_workspaces WHERE id = ANY($1::uuid[])', [
        createdWorkspaceIds,
      ]);
    }
    if (createdSessionIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])', [
        createdSessionIds,
      ]);
    }
    await rm(tempRoot, { recursive: true, force: true });
    await rm(outsideSecretDir, { recursive: true, force: true });
    await ctx.cleanup();
  });

  it('mounts local directory, enforces .gitignore & path traversal security, caches AST symbols in Redis with edit invalidation, and powers Pi Agent tools', async () => {
    // 1. Mount local workspace
    const mountRes = await ctx.app.request('/api/sources/local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: tempRoot, name: 'graph-fixture' }),
    });
    expect(mountRes.status).toBe(201);
    const workspace = SourceWorkspaceSchema.parse(await mountRes.json());
    createdWorkspaceIds.push(workspace.id);
    expect(workspace.status).toBe('ready');

    // 2. Directory tree respects .gitignore & excludes escaping symlinks
    const treeRes = await ctx.app.request(`/api/sources/workspaces/${workspace.id}/tree`);
    expect(treeRes.status).toBe(200);
    const treeJson = (await treeRes.json()) as { tree: Array<{ path: string }> };
    const serializedTree = JSON.stringify(treeJson.tree);
    expect(serializedTree).toContain('src/dijkstra.ts');
    expect(serializedTree).toContain('README.md');
    expect(serializedTree).not.toContain('ignored.log');
    expect(serializedTree).not.toContain('secret-dir');
    expect(serializedTree).not.toContain('escape-link.txt');

    // 3. Path traversal & symlink escape attacks are strictly blocked (403)
    const dotDotRes = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/file?path=../../etc/passwd`,
    );
    expect(dotDotRes.status).toBe(403);
    expect(await dotDotRes.json()).toMatchObject({ code: 'PATH_TRAVERSAL_BLOCKED' });

    const symlinkRes = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/file?path=escape-link.txt`,
    );
    expect(symlinkRes.status).toBe(403);
    expect(await symlinkRes.json()).toMatchObject({ code: 'PATH_TRAVERSAL_BLOCKED' });

    // Binary file read is cleanly rejected (422)
    const binRes = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/file?path=binary.png`,
    );
    expect(binRes.status).toBe(422);

    // 4. AST symbol outline: first call parses (cached: false), second call hits Redis (cached: true)
    const sym1Res = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/symbols?path=src/dijkstra.ts`,
    );
    expect(sym1Res.status).toBe(200);
    const sym1 = SourceSymbolsResponseSchema.parse(await sym1Res.json());
    expect(sym1.cached).toBe(false);
    expect(sym1.symbols.map((s) => s.name)).toEqual(
      expect.arrayContaining([
        'GraphEdge',
        'relaxEdge',
        'MinPriorityQueue',
        'MinPriorityQueue.push',
      ]),
    );
    const relaxSym = sym1.symbols.find((s) => s.name === 'relaxEdge');
    expect(relaxSym?.line).toBe(6);

    const sym2Res = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/symbols?path=src/dijkstra.ts`,
    );
    const sym2 = SourceSymbolsResponseSchema.parse(await sym2Res.json());
    expect(sym2.cached).toBe(true);
    expect(sym2.symbols).toEqual(sym1.symbols);

    // Modify file content -> content-hash cache key automatically invalidates!
    await writeFile(
      join(tempRoot, 'src', 'dijkstra.ts'),
      [
        'export interface GraphEdge { to: string; weight: number; }',
        'export function relaxEdge(distU: number, weight: number, distV: number): number {',
        '  return Math.min(distU + weight, distV);',
        '}',
        'export function heuristicManhattan(dx: number, dy: number): number {',
        '  return Math.abs(dx) + Math.abs(dy);',
        '}',
      ].join('\n'),
      'utf8',
    );
    const sym3Res = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/symbols?path=src/dijkstra.ts`,
    );
    const sym3 = SourceSymbolsResponseSchema.parse(await sym3Res.json());
    expect(sym3.cached).toBe(false);
    expect(sym3.symbols.some((s) => s.name === 'heuristicManhattan')).toBe(true);

    // 5. Line range reading & keyword search
    const fileRes = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/file?path=src/dijkstra.ts&startLine=2&endLine=4`,
    );
    expect(fileRes.status).toBe(200);
    const fileContent = SourceFileContentSchema.parse(await fileRes.json());
    expect(fileContent.startLine).toBe(2);
    expect(fileContent.endLine).toBe(4);
    expect(fileContent.content).toContain('relaxEdge');

    const searchRes = await ctx.app.request(
      `/api/sources/workspaces/${workspace.id}/search?q=heuristicManhattan`,
    );
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as {
      matches: Array<{ path: string; lineNumber: number }>;
    };
    expect(searchJson.matches[0]).toMatchObject({ path: 'src/dijkstra.ts', lineNumber: 5 });

    // 6. Pi Agent uses source tools (tree -> symbols -> read lines) during a real turn
    const session = LearningSessionSchema.parse(
      await (
        await ctx.app.request('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: '源码精读测试',
            activeWorkspaceId: workspace.id,
          }),
        })
      ).json(),
    );
    createdSessionIds.push(session.id);

    const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '帮我分析 relaxEdge 的逻辑',
        workspaceId: workspace.id,
        modelConfig: {
          provider: 'openai',
          model: 'gpt-4.1',
          apiKey: 'sk-src-test',
        },
      }),
    });
    expect(turnRes.status).toBe(200);
    const events = parseSseFrames(await turnRes.text());
    const toolEnds = events
      .filter((e) => e.payload.type === 'tool_end')
      .map((e) => (e.payload.type === 'tool_end' ? e.payload.toolName : ''));
    expect(toolEnds).toEqual(
      expect.arrayContaining(['list_source_tree', 'get_file_symbols', 'read_source_lines']),
    );
    const completed = events.find((e) => e.payload.type === 'turn_completed');
    expect(completed?.payload.type === 'turn_completed' && completed.payload.text).toContain(
      '[src/dijkstra.ts:6-12]',
    );
  });
});
