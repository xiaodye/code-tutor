import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROMPTS_DIR = dirname(fileURLToPath(import.meta.url));
const MAX_PROMPT_FRAGMENT_DEPTH = 8;

/**
 * 读取 prompts 目录下的 Markdown 提示词文件并去除首尾空白。
 * @param name 提示词文件名（不含 `.md` 扩展名）
 * @returns
 */
function readPromptSource(name: string): string {
  const filePath = join(PROMPTS_DIR, `${name}.md`);
  try {
    return readFileSync(filePath, 'utf8').trim();
  } catch (error) {
    throw new Error(`无法加载提示词 ${name}：${filePath}`, { cause: error });
  }
}

/**
 * 展开提示词中的 `{{片段名}}` 占位符，名称对应同目录下的 Markdown 文件名。
 * 片段可以嵌套引用；未知片段、循环引用或嵌套过深会在加载时抛出错误。
 * @param template 含占位符的提示词模板
 * @param fragments 可引用的片段表（键为不含 `.md` 的文件名）
 * @returns
 */
function renderPromptTemplate(
  template: string,
  fragments: Readonly<Record<string, string>>,
): string {
  let rendered = template;

  for (let depth = 0; depth <= MAX_PROMPT_FRAGMENT_DEPTH; depth += 1) {
    let replaced = false;
    rendered = rendered.replace(/\{\{([a-z0-9-]+)\}\}/g, (_match, name: string) => {
      const fragment = fragments[name];
      if (fragment === undefined) {
        throw new Error(`未知提示词片段：${name}`);
      }
      replaced = true;
      return fragment;
    });
    if (!replaced) return rendered;
  }

  throw new Error('提示词片段嵌套超过 8 层或存在循环引用');
}

const sources = {
  quizDesignRules: readPromptSource('quiz-design-rules'),
  labVisualDesignSpec: readPromptSource('lab-visual-design-spec'),
  labTeachingSpec: readPromptSource('lab-teaching-spec'),
  tutorSystem: readPromptSource('tutor-system'),
  labGeneratorSystem: readPromptSource('lab-generator-system'),
  labIteratorSystem: readPromptSource('lab-iterator-system'),
  labHealerSystem: readPromptSource('lab-healer-system'),
} as const;

const fragments: Readonly<Record<string, string>> = {
  'quiz-design-rules': sources.quizDesignRules,
  'lab-visual-design-spec': sources.labVisualDesignSpec,
  'lab-teaching-spec': sources.labTeachingSpec,
  'tutor-system': sources.tutorSystem,
  'lab-generator-system': sources.labGeneratorSystem,
  'lab-iterator-system': sources.labIteratorSystem,
  'lab-healer-system': sources.labHealerSystem,
};

/** 主私教与交互课件共用的出题标准 */
export const QUIZ_DESIGN_RULES = renderPromptTemplate(sources.quizDesignRules, fragments);

/** 首次生成、原地增量修改与 Self-Healing 共用的视觉同源与明暗主题规范 */
export const LAB_VISUAL_DESIGN_SPEC = renderPromptTemplate(sources.labVisualDesignSpec, fragments);

/** 主私教对话的 system prompt：教学法、单轮协议、来源边界与课件协作规则 */
export const TUTOR_SYSTEM_PROMPT = renderPromptTemplate(sources.tutorSystem, fragments);

/** 交互课件首次生成的独立子调用 system prompt */
export const LAB_GENERATOR_SYSTEM_PROMPT = renderPromptTemplate(
  sources.labGeneratorSystem,
  fragments,
);

/** 交互课件原地增量迭代的独立子调用 system prompt */
export const LAB_ITERATOR_SYSTEM_PROMPT = renderPromptTemplate(
  sources.labIteratorSystem,
  fragments,
);

/** 交互课件 Self-Healing 修复的独立子调用 system prompt */
export const LAB_HEALER_SYSTEM_PROMPT = renderPromptTemplate(sources.labHealerSystem, fragments);
