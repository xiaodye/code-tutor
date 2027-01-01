/**
 * WarmTutor 服务端 Agent 子系统统一对外门面。
 * 集中暴露模型运行时与流类型、主对话流式运行入口、上下文工程、原生工具装配、
 * 独立交互课件子 Agent、HTML 强校验器与提示词常量，保持外部模块单向依赖清晰边界。
 */

export {
  DEFAULT_FALLBACK_MAX_TOKENS,
  defaultPiStreamFn,
  isIncompletePiStopReason,
  piModels,
  resolvePiApiKey,
  resolvePiModel,
  type PiStreamFnFactory,
  type PiStreamScene,
} from './model/runtime.js';

export {
  runIndependentPiSubcall,
  type IndependentSubcallInput,
  type IndependentSubcallResult,
} from './model/subcall.js';

export { runTutorAgent, type RunTutorAgentInput, type TutorAgentEvent } from './tutor-agent.js';

export {
  createTutorConvertToLlm,
  formatMilestonePrompt,
  hydrateHistoryToPiMessages,
  type TutorDynamicContext,
} from './context.js';

export {
  createTutorTools,
  type TutorBackgroundLabSpec,
  type TutorToolContext,
  type TutorToolDetails,
  type TutorToolLabUpdate,
  type TutorToolLessonUpdate,
} from './tools/index.js';

export {
  createLabSubagent,
  DEFAULT_LAB_GEN_TIMEOUT_MS,
  DEFAULT_LAB_HEAL_TIMEOUT_MS,
  type GenerateLabHtmlInput,
  type HealLabHtmlInput,
  type IterateLabHtmlInput,
  type LabSubagent,
  type LabSubagentDependencies,
  type LabSubagentResult,
  type LabSubcallBaseInput,
} from './lab-subagent.js';

export {
  validateAndExtractLabHtml,
  type LabHtmlValidationResult,
  type ValidateLabHtmlOptions,
} from './lab-html-validator.js';

export {
  LAB_GENERATOR_SYSTEM_PROMPT,
  LAB_HEALER_SYSTEM_PROMPT,
  LAB_ITERATOR_SYSTEM_PROMPT,
  LAB_VISUAL_DESIGN_SPEC,
  QUIZ_DESIGN_RULES,
  TUTOR_SYSTEM_PROMPT,
} from './prompts/index.js';
