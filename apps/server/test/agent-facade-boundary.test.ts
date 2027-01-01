import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as agentFacade from '../src/agent/index.js';

const SERVER_SRC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
const AGENT_SRC_DIR = resolve(SERVER_SRC_DIR, 'agent');

function collectTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

const STATIC_IMPORT_OR_REEXPORT_RE =
  /^\s*(?:import|export)\s+(type\s+)?[\s\S]*?\bfrom\s+['"]([^'"]+)['"]\s*;|^\s*import\s+['"]([^'"]+)['"]\s*;/gm;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

const FORBIDDEN_MODULES_RE =
  /(?:^|\/)(?:redis|routes|db)(?:\/|$)|^(?:ioredis|hono|drizzle-orm|pg|bullmq)(?:\/|$)/;

const DOMAIN_PORT_MODULES_RE = /(?:\.\.\/)+(?:services|repositories)\//;
const DEEP_AGENT_IMPORT_RE = /(?:^|\/)agent\/(?!index\.js$)/;

function extractModuleSpecifiers(
  content: string,
): Array<{ specifier: string; isTypeOnly: boolean }> {
  const found: Array<{ specifier: string; isTypeOnly: boolean }> = [];
  for (const match of content.matchAll(STATIC_IMPORT_OR_REEXPORT_RE)) {
    found.push({
      isTypeOnly: Boolean(match[1]),
      specifier: match[2] ?? match[3] ?? '',
    });
  }
  for (const match of content.matchAll(DYNAMIC_IMPORT_RE)) {
    found.push({
      isTypeOnly: false,
      specifier: match[1] ?? '',
    });
  }
  return found;
}

describe('agent subsystem facade and dependency boundaries', () => {
  it('exposes model runtime, tutor runner, context helpers, tools, lab subagent, validator, and prompts from agent/index', () => {
    expect(typeof agentFacade.defaultPiStreamFn).toBe('function');
    expect(typeof agentFacade.resolvePiModel).toBe('function');
    expect(typeof agentFacade.resolvePiApiKey).toBe('function');
    expect(typeof agentFacade.isIncompletePiStopReason).toBe('function');
    expect(typeof agentFacade.runIndependentPiSubcall).toBe('function');
    expect(typeof agentFacade.runTutorAgent).toBe('function');
    expect(typeof agentFacade.createTutorTools).toBe('function');
    expect(typeof agentFacade.createTutorConvertToLlm).toBe('function');
    expect(typeof agentFacade.hydrateHistoryToPiMessages).toBe('function');
    expect(typeof agentFacade.formatMilestonePrompt).toBe('function');
    expect(typeof agentFacade.createLabSubagent).toBe('function');
    expect(typeof agentFacade.validateAndExtractLabHtml).toBe('function');
    expect(typeof agentFacade.TUTOR_SYSTEM_PROMPT).toBe('string');
    expect(typeof agentFacade.LAB_GENERATOR_SYSTEM_PROMPT).toBe('string');
    expect(typeof agentFacade.LAB_ITERATOR_SYSTEM_PROMPT).toBe('string');
    expect(typeof agentFacade.LAB_HEALER_SYSTEM_PROMPT).toBe('string');
    expect(typeof agentFacade.LAB_VISUAL_DESIGN_SPEC).toBe('string');
    expect(typeof agentFacade.QUIZ_DESIGN_RULES).toBe('string');
  });

  it('has zero reverse imports of Redis SSE bus, HTTP routes, or DB client modules inside src/agent', () => {
    const violations: string[] = [];

    for (const filePath of collectTsFiles(AGENT_SRC_DIR)) {
      const content = readFileSync(filePath, 'utf8');
      const relPath = relative(AGENT_SRC_DIR, filePath);

      for (const { specifier, isTypeOnly } of extractModuleSpecifiers(content)) {
        if (FORBIDDEN_MODULES_RE.test(specifier)) {
          violations.push(`${relPath} imports forbidden module "${specifier}"`);
        }

        if (!isTypeOnly && DOMAIN_PORT_MODULES_RE.test(specifier)) {
          violations.push(
            `${relPath} has runtime import from domain layer "${specifier}" (only import type is allowed)`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('ensures server source modules outside src/agent import exclusively through the agent/index facade', () => {
    const violations: string[] = [];

    for (const filePath of collectTsFiles(SERVER_SRC_DIR)) {
      if (filePath.startsWith(`${AGENT_SRC_DIR}/`)) continue;
      const content = readFileSync(filePath, 'utf8');
      const relPath = relative(SERVER_SRC_DIR, filePath);

      for (const { specifier } of extractModuleSpecifiers(content)) {
        if (DEEP_AGENT_IMPORT_RE.test(specifier)) {
          violations.push(`${relPath} bypasses agent/index facade with "${specifier}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
