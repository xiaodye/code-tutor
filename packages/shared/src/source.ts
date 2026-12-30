import { z } from 'zod';

/** 源码学习工作区来源类型枚举（本地目录挂载 / GitHub 公开仓库浅克隆） */
export const SourceKindSchema = z.enum(['local', 'github']);
/** 源码工作区来源类型 */
export type SourceKind = z.infer<typeof SourceKindSchema>;

/** 源码工作区准备状态枚举 */
export const SourceWorkspaceStatusSchema = z.enum(['queued', 'cloning', 'ready', 'failed']);
/** 源码工作区准备状态类型 */
export type SourceWorkspaceStatus = z.infer<typeof SourceWorkspaceStatusSchema>;

/** 持久化在 PostgreSQL 中的源码学习工作区实体 Schema */
export const SourceWorkspaceSchema = z.object({
  /** 工作区主键（UUID） */
  id: z.string().uuid(),
  /** 可选关联的学习会话主键（UUID） */
  sessionId: z.string().uuid().nullable(),
  /** 工作区展示名称（目录名或 owner/repo） */
  name: z.string().min(1),
  /** 工作区来源分类（local / github） */
  kind: SourceKindSchema,
  /** 规范化后的受控本地根目录绝对路径（未就绪前可为 null） */
  rootPath: z.string().nullable(),
  /** GitHub 公开仓库地址（本地挂载时为 null） */
  repoUrl: z.string().nullable(),
  /** 指定的克隆分支名称（未指定时为 null，使用远端默认分支） */
  branch: z.string().nullable(),
  /** 当前工作区就绪状态 */
  status: SourceWorkspaceStatusSchema,
  /** 克隆或挂载失败时的可读错误原因 */
  errorMessage: z.string().nullable(),
  /** 关联的 BullMQ 异步任务 ID（本地挂载时为 null） */
  jobId: z.string().nullable(),
  /** 索引统计到的受控源码文件总数 */
  fileCount: z.number().int().nonnegative(),
  /** 工作区创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string(),
  /** 工作区最近更新时间（ISO-8601 UTC 字符串） */
  updatedAt: z.string(),
});
/** 源码学习工作区实体 */
export type SourceWorkspace = z.infer<typeof SourceWorkspaceSchema>;

/** 挂载受控本地代码/Markdown 目录入参 Schema */
export const MountLocalSourceInputSchema = z.object({
  /** 待挂载的本地目录路径 */
  path: z.string().min(1).max(1024),
  /** 可选自定义展示名称（默认取目录名） */
  name: z.string().min(1).max(120).optional(),
  /** 可选自动关联到指定学习会话 UUID */
  sessionId: z.string().uuid().optional(),
});
/** 挂载本地源码目录入参 */
export type MountLocalSourceInput = z.infer<typeof MountLocalSourceInputSchema>;

/** 提交 GitHub 公开仓库异步浅克隆入参 Schema */
export const ImportGithubRepoInputSchema = z.object({
  /** GitHub 公开仓库 HTTPS URL（如 https://github.com/owner/repo） */
  repoUrl: z.string().min(1).max(512),
  /** 可选指定分支名（省略时浅克隆默认分支） */
  branch: z.string().min(1).max(120).optional(),
  /** 可选自动关联到指定学习会话 UUID */
  sessionId: z.string().uuid().optional(),
});
/** 导入 GitHub 仓库入参 */
export type ImportGithubRepoInput = z.infer<typeof ImportGithubRepoInputSchema>;

/** 源码目录树单个文件或目录节点 */
export interface SourceTreeNode {
  /** 文件或目录基名 */
  name: string;
  /** 相对工作区根目录的 POSIX 路径 */
  path: string;
  /** 节点类型（文件或目录） */
  kind: 'file' | 'directory';
  /** 文件字节大小（仅 file 节点存在） */
  size?: number;
  /** 推断出的源码语言标识（仅 file 节点存在） */
  language?: string;
  /** 子节点列表（仅 directory 节点存在） */
  children?: SourceTreeNode[];
}

/** 源码目录树节点递归校验 Schema */
export const SourceTreeNodeSchema: z.ZodType<SourceTreeNode> = z.lazy(() =>
  z.object({
    /** 文件或目录基名 */
    name: z.string().min(1),
    /** 相对工作区根目录的 POSIX 路径 */
    path: z.string(),
    /** 节点类型（文件或目录） */
    kind: z.enum(['file', 'directory']),
    /** 文件字节大小（单位：字节） */
    size: z.number().int().nonnegative().optional(),
    /** 推断出的源码语言标识 */
    language: z.string().optional(),
    /** 目录下的子节点列表 */
    children: z.array(SourceTreeNodeSchema).optional(),
  }),
);

/** 单个 AST 代码符号大纲条目 Schema */
export const SourceSymbolSchema = z.object({
  /** 符号名称（函数名、类名、接口名或标题文本） */
  name: z.string().min(1),
  /** 符号语义类别 */
  kind: z.enum(['function', 'class', 'interface', 'type', 'enum', 'method', 'variable', 'heading']),
  /** 符号声明起始行号（1-based） */
  line: z.number().int().positive(),
  /** 符号声明结束行号（1-based） */
  endLine: z.number().int().positive(),
  /** 是否为模块导出符号 */
  exported: z.boolean(),
  /** 可选简明签名或父容器名称 */
  signature: z.string().optional(),
});
/** 单个 AST 代码符号条目 */
export type SourceSymbol = z.infer<typeof SourceSymbolSchema>;

/** 文件 AST 符号大纲查询响应 Schema（含 Redis 缓存命中标记） */
export const SourceSymbolsResponseSchema = z.object({
  /** 相对工作区根目录的文件路径 */
  path: z.string().min(1),
  /** 识别出的编程语言类型 */
  language: z.string(),
  /** 本次响应是否命中 Redis AST 缓存 */
  cached: z.boolean(),
  /** 提取出的有序符号大纲列表 */
  symbols: z.array(SourceSymbolSchema),
});
/** 文件 AST 符号大纲响应 */
export type SourceSymbolsResponse = z.infer<typeof SourceSymbolsResponseSchema>;

/** 按行区间读取的源码内容响应 Schema */
export const SourceFileContentSchema = z.object({
  /** 相对工作区根目录的文件路径 */
  path: z.string().min(1),
  /** 识别出的编程语言类型 */
  language: z.string(),
  /** 文件总行数 */
  totalLines: z.number().int().nonnegative(),
  /** 本次返回起始行号（1-based） */
  startLine: z.number().int().positive(),
  /** 本次返回结束行号（1-based） */
  endLine: z.number().int().nonnegative(),
  /** 选中行区间拼接后的源码文本 */
  content: z.string(),
  /** 带行号的逐行源码数组（便于前端高亮与跳转） */
  lines: z.array(
    z.object({
      /** 1-based 行号 */
      lineNumber: z.number().int().positive(),
      /** 该行原始代码文本 */
      text: z.string(),
    }),
  ),
});
/** 按行读取的源码内容响应 */
export type SourceFileContent = z.infer<typeof SourceFileContentSchema>;

/** 源码关键词搜索单条命中记录 Schema */
export const SourceSearchMatchSchema = z.object({
  /** 命中的相对文件路径 */
  path: z.string().min(1),
  /** 命中行号（1-based） */
  lineNumber: z.number().int().positive(),
  /** 命中行裁剪后的源码文本 */
  text: z.string(),
});
/** 源码搜索单条命中记录 */
export type SourceSearchMatch = z.infer<typeof SourceSearchMatchSchema>;

/** BullMQ 异步后台任务状态查询响应 Schema（含死信隔离状态） */
export const BackgroundJobStatusSchema = z.object({
  /** BullMQ 任务唯一标识 */
  jobId: z.string().min(1),
  /** 所属队列名称 */
  queue: z.string().min(1),
  /** 任务生命周期状态（dead_letter 表示已耗尽重试并隔离至死信队列） */
  state: z.enum(['waiting', 'active', 'completed', 'failed', 'delayed', 'dead_letter']),
  /** 已尝试执行次数 */
  attemptsMade: z.number().int().nonnegative(),
  /** 配置的最大重试次数 */
  maxAttempts: z.number().int().positive(),
  /** 任务执行进度百分比（0~100） */
  progress: z.number().min(0).max(100),
  /** 若关联源码工作区，返回对应工作区 UUID */
  workspaceId: z.string().uuid().nullable(),
  /** 失败或进入死信时的错误原因 */
  failedReason: z.string().nullable(),
  /** 任务创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string().nullable(),
  /** 任务完成或失败时间（ISO-8601 UTC 字符串） */
  finishedAt: z.string().nullable(),
});
/** BullMQ 后台任务状态响应 */
export type BackgroundJobStatus = z.infer<typeof BackgroundJobStatusSchema>;
