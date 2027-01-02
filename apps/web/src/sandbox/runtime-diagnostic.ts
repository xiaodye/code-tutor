import type { InteractiveLab, SandboxRuntimeErrorMessage } from '@warm-tutor/shared';

/** 宿主记录的单个课件在本渲染版本内的最近一次运行时诊断 */
export interface LabRuntimeDiagnostic {
  /** 所属课件 UUID */
  labId: string;
  /** 异常发生时课件的渲染版本键（课件 ID + updatedAt） */
  renderKey: string;
  /** 课件展示标题，用于复制文本中标识来源 */
  title: string;
  /** 捕获到的错误消息纯文本 */
  message: string;
  /** 异常发生的行号（浏览器提供时才有） */
  line?: number;
  /** 异常发生的列号（浏览器提供时才有） */
  col?: number;
  /** 错误调用堆栈（浏览器提供时才有） */
  stack?: string;
  /** 宿主捕获该异常的 Unix 毫秒时间戳 */
  capturedAt: number;
}

/**
 * 生成课件渲染版本键；HTML 更新后 updatedAt 变化，旧诊断自然失效。
 * @param lab 课件实体或仅含 ID 与更新时间的子集
 * @returns
 */
export function labRenderKey(lab: Pick<InteractiveLab, 'id' | 'updatedAt'>): string {
  return `lab-${lab.id}-${lab.updatedAt}`;
}

/**
 * 将沙箱异常消息转为按课件与渲染版本归属的宿主诊断。
 * @param lab 发生异常的课件
 * @param error 沙箱上报的运行时错误
 * @returns
 */
export function createLabRuntimeDiagnostic(
  lab: Pick<InteractiveLab, 'id' | 'title' | 'updatedAt'>,
  error: SandboxRuntimeErrorMessage,
): LabRuntimeDiagnostic {
  return {
    labId: lab.id,
    renderKey: labRenderKey(lab),
    title: lab.title,
    message: error.message,
    ...(error.line !== undefined ? { line: error.line } : {}),
    ...(error.col !== undefined ? { col: error.col } : {}),
    ...(error.stack !== undefined ? { stack: error.stack } : {}),
    capturedAt: error.timestamp,
  };
}

/**
 * 格式化可用的行列号位置文本；两者都缺失时返回 null。
 * @param diagnostic 运行时诊断
 * @returns
 */
export function formatLabRuntimeDiagnosticLocation(
  diagnostic: Pick<LabRuntimeDiagnostic, 'line' | 'col'>,
): string | null {
  const locationParts: string[] = [];
  if (diagnostic.line !== undefined) {
    locationParts.push(`第 ${diagnostic.line} 行`);
  }
  if (diagnostic.col !== undefined) {
    locationParts.push(`第 ${diagnostic.col} 列`);
  }
  return locationParts.length > 0 ? locationParts.join('，') : null;
}

/**
 * 格式化可复制的诊断文本：包含课件标题、错误消息以及可用的行列号和堆栈。
 * @param diagnostic 运行时诊断
 * @returns
 */
export function formatLabRuntimeDiagnostic(diagnostic: LabRuntimeDiagnostic): string {
  const lines = [`课件：${diagnostic.title}`, `错误：${diagnostic.message}`];
  const location = formatLabRuntimeDiagnosticLocation(diagnostic);
  if (location) {
    lines.push(`位置：${location}`);
  }
  if (diagnostic.stack) {
    lines.push('堆栈：', diagnostic.stack);
  }
  return lines.join('\n');
}
