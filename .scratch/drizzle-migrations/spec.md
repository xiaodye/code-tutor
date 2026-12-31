# 以 Drizzle Migrations 取代手写数据库 Bootstrap 规格说明书

Status: ready-for-agent

## Problem Statement

当前数据库结构存在两份手工维护的真相：`apps/server/src/db/schema.ts` 用 Drizzle 定义全部业务表，`apps/server/src/db/bootstrap.ts` 又用一份 270 多行的原始 SQL 建出同样的表和索引。仓库虽然安装了 `drizzle-kit` 并存在 `drizzle.config.ts`，但没有任何已提交的迁移文件，`drizzle-kit` 也没有进入构建、测试或部署流程。

这带来四个直接问题：

1. **Schema 双份维护且已经存在漂移风险**：新增字段、索引或约束时，必须同时修改 Drizzle Schema 和手写 DDL；后者不参与类型检查，也没有任何机制提醒维护者漏改。
2. **没有可审查的迁移历史**：数据库为什么变成现在这样，只能读取当前这份聚合 SQL；无法查看某次结构变化的独立 diff，也无法按环境确认已执行到哪一版结构。
3. **正常启动会执行破坏性 DDL**：`ensureSchema` 每次启动都会执行 `DROP TABLE`、`DROP COLUMN`、`DELETE FROM ... WHERE user_id IS NULL` 等语句，即使绝大多数启动并没有结构变化；同时 `src/index.ts` 在 bootstrap 失败后只打印日志并继续启动，存在“数据库结构未就绪但服务已开始接流量”的风险。
4. **测试依赖运行时清理行为**：集成测试和 Vitest 配置都围绕 `ensureSchema` 编写，其中两个测试专门在结构已就绪后重新创建旧表、放宽约束，再调用 `ensureSchema` 验证清理逻辑。这实际上是在把“每次启动都跑破坏性 DDL”当作长期能力使用。

## Solution

将 `apps/server/src/db/schema.ts` 确立为数据库结构的唯一真相，用 `drizzle-kit generate` 生成并提交版本化迁移，用 Drizzle 官方 migrator 在启动和测试时执行迁移，删除全部手写 bootstrap DDL。

具体包括：

1. 在 `apps/server/drizzle/` 建立迁移目录，提交 baseline 迁移及 Drizzle 元数据。
2. 把当前 `BOOTSTRAP_SQL` 中**尚未迁移的一次性历史升级动作**原样搬进一个显式的 legacy 迁移，使其只执行一次，不再出现在正常启动路径中。
3. 新增统一的 `runMigrations(database)`：使用 Drizzle migrator，在同一个数据库连接会话上持有 PostgreSQL advisory lock 后执行，保证 server、worker 与测试多进程并发启动时不会互相竞争；迁移失败即启动失败，不再吞掉异常。
4. 保持“新环境零手工迁移即可启动”的体验：server/worker 启动时自动执行待应用迁移；同时提供显式的 `db:generate` 与 `db:migrate` 脚本，供开发、CI 与运维单独使用。
5. 集成测试改走同一个 migrator；CI 增加 Schema 与迁移文件不一致的漂移检查。

## User Stories

### Schema 变更与代码审查

1. 作为维护者，我修改业务表结构时只需要编辑 `schema.ts`，执行 `db:generate` 生成迁移 SQL，再把 Schema 与迁移文件一起提交，不再手写一份重复的 `CREATE TABLE`。
2. 作为代码审查者，我希望每一次结构变化都对应一个独立、可读、可追踪的迁移文件，能够只看该文件确认新增/删除的列、索引与约束。
3. 作为维护者，我希望 CI 能发现“改了 `schema.ts` 却没有提交对应迁移”的情况，避免再次出现两份结构真相。
4. 作为维护者，我希望日常结构变更禁止使用 `drizzle-kit push` 直接改库，所有环境都执行同一套版本化迁移文件。

### 新环境与既有环境升级

5. 作为新环境的部署者，我希望空数据库在后端启动时自动建好全部表结构，不需要手工执行 SQL，也不需要先运行独立迁移命令。
6. 作为已有数据库的部署者，我希望升级时保留全部现有用户、会话、课件、活教材与账本数据，不能被 baseline 迁移重复建表或清空。
7. 作为已有数据库的部署者，我希望当前发布版 `ensureSchema` 中承担的历史升级语义（退役旧版本表/列、补齐旧列、清理无归属数据并收紧 `user_id` 约束）只执行一次，后续重启不会再次触发破坏性语句。
8. 作为部署者，我希望迁移历史上能明确记录当前数据库已应用到哪个迁移版本，而不是靠猜测表是否存在。

### 启动可靠性与并发安全

9. 作为部署者，我希望 server 与 worker 同时启动时，只有一个进程实际执行待应用迁移，另一个等待其完成后再继续启动，不能出现并发建表、迁移记录重复或死锁。
10. 作为部署者，我希望迁移失败时进程直接退出并给出清晰错误，而不是继续启动一个使用未就绪数据库的服务。
11. 作为开发者，我希望在已是最新结构的数据库上重复启动、重复执行迁移都完全不改变数据，也不产生额外迁移记录。
12. 作为运维人员，我可以显式运行 `db:migrate` 提前完成迁移，再启动应用；显式执行和启动时自动执行必须走同一个 runner、同一套锁与同一份迁移目录。

### 测试与交付

13. 作为测试维护者，我希望所有集成测试在真实的 PostgreSQL 上通过同一个 `runMigrations` 准备结构，不再保留一套只给测试使用的 `ensureSchema`。
14. 作为测试维护者，我希望验证旧库升级行为时，先构造旧结构再执行迁移，而不是先迁移完成、手工伪造旧对象、再期待运行时逻辑把它清掉。
15. 作为部署者，我希望生产镜像和 `pnpm deploy` 产物中包含迁移目录；否则应用启动时会因找不到迁移文件失败，而本地源码运行却一切正常。
16. 作为测试维护者，我希望并发启动、空库初始化、已有库升级、重复执行与迁移失败阻断启动这些场景都有自动化或明确的一次性验收记录。

## Implementation Decisions

### 1. 单一只读 Schema 与版本化迁移目录

- `apps/server/src/db/schema.ts` 是唯一结构定义源；Drizzle 生成的迁移快照与 SQL 文件提交到 `apps/server/drizzle/`。
- `drizzle.config.ts` 保持 `out: './drizzle'`，并确保 `db:generate` 从 `src/db/schema.ts` 生成迁移。
- 迁移目录、`meta/` 快照与 `_journal.json` 都必须提交；不能只提交 SQL 而不提交元数据。
- 日常结构变更流程固定为：修改 `schema.ts` → `db:generate` → 人工审查生成 SQL → 连同快照一起提交。禁止手改 `schema.ts` 之外的建表 SQL 作为日常流程。
- 数据回填、清理、改约束等无法由结构 diff 表达的升级，使用 `drizzle-kit generate --custom` 创建显式自定义迁移，并单独审查其数据影响。

### 2. 初始 baseline 与一次性 legacy 迁移

- 第一份迁移为 baseline：由当前 `schema.ts` 生成，完整覆盖当前 12 张业务表、索引与外键。
- baseline 必须能在“空库”和“已经由当前发布版 `ensureSchema` 建过表、但没有 Drizzle 迁移记录”的库上安全执行。为支持后者，生成的 baseline SQL 需要调整为幂等的 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` 形式；不得包含 `DROP`、`DELETE` 或数据改写。幂等化只允许调整 SQL 语句形式，不能偏离 `schema.ts` 的最终结构。
- 在 baseline 之后插入一个显式的 legacy 迁移，用来承接当前 `BOOTSTRAP_SQL` 中已经存在的历史升级动作：
  - 退役 `interactive_lab_versions`、`lesson_revisions` 等旧版本表及旧 `version` 列；
  - 补齐旧库缺失的历史列（如 `user_id`、`section_id`、`research_steps`、`change_cards`、`selection_quote` 等）；
  - 按当前发布版既有语义清理无归属 `user_id IS NULL` 的遗留数据，并收紧 `NOT NULL` 与外键约束。
- legacy 迁移中的每一段都必须对“新库/已是当前结构”的场景保持无操作（例如先探测列或约束是否存在，再执行变更），从而保证空库、当前库与旧库都能走到同一最终结构。
- **只有这个一次性 legacy 迁移允许包含删除旧对象与清理无主数据的破坏性语句**。Drizzle journal 保证它只运行一次；后续正常启动不得再执行任何数据清理。
- legacy 迁移之后，任何新的结构变化都通过 `db:generate` 生成常规迁移，不再向启动代码加入 DDL。

### 3. 统一迁移 Runner

- 新增 `apps/server/src/db/migrate.ts`，导出 `runMigrations(database)`；内部使用 `drizzle-orm/node-postgres/migrator` 的 `migrate`，不再维护自研建表逻辑。
- 迁移执行前，在**专用数据库连接**上获取 PostgreSQL advisory lock，并在同一会话上执行 migrator，结束后在 `finally` 中释放连接与锁。锁不能只加在连接池的另一个连接上，否则不能阻止并发迁移。
- 迁移目录通过模块相对路径解析（源码运行与 `dist` 运行必须指向同一个 `apps/server/drizzle`），不得依赖进程当前工作目录。
- `runMigrations` 在迁移失败时直接抛出异常；`src/index.ts` 与 `src/worker.ts` 必须 `await` 成功后才启动监听或消费任务，删除当前“记录日志后继续启动”的 catch-and-continue 行为。
- 删除 `apps/server/src/db/bootstrap.ts` 及 `ensureSchema`/`ensureMemorySchema` 全部调用；不保留一个内部仍跑手写 SQL 的兼容别名。
- server 与 worker 都继续在启动时自动迁移，保留零手工迁移体验；两者调用同一个 runner，由 advisory lock 串行化。

### 4. 脚本与运维入口

- `apps/server/package.json` 增加：
  - `db:generate`：调用 `drizzle-kit generate`；
  - `db:migrate`：通过一个薄 CLI 入口加载环境并调用 `runMigrations`，用于 CI/运维预执行。
- `db:migrate` 与启动时自动迁移必须复用同一个 runner；不能出现“CLI 走 `drizzle-kit migrate`、进程启动走另一套逻辑”的双路径。
- 不引入 `drizzle-kit push` 作为正式环境迁移方式；它只可能在本地临时探索，不进入脚本与文档流程。
- 启动时自动迁移失败属于致命错误，进程以非零状态退出；错误信息需保留迁移目录、连接目标（脱敏）与底层数据库错误，便于定位。

### 5. 测试迁移路径

- 所有 `ensureSchema` / `ensureMemorySchema` 调用替换为 `runMigrations`；测试继续使用真实 PostgreSQL。
- 迁移在测试进程启动或每个测试上下文初始化时执行都可以，但必须走正式 runner；已最新时再调用应当是无操作。
- 重写两个依赖“运行时清理旧对象”的测试思路：
  - 旧版本表/列退役、无主 `user_id` 数据清理必须验证的是“在尚未执行迁移的旧结构上，迁移执行后达到目标结构”；
  - 不允许在执行完迁移的库上再手工制造旧对象，然后要求程序在普通启动时清理。
- 测试应覆盖：空库初始化、当前结构库首次接入迁移、重复执行幂等、server/worker 并发启动串行化、迁移失败阻断启动、旧库一次性清理后二次启动不再删除真实数据。
- 为避免破坏共享测试库，旧库升级测试可使用独立临时 schema/测试库或一次性数据库准备；具体隔离方式由实现选择，但不得依赖清空共享库。

### 6. 迁移产物的构建与部署

- `drizzle/` 不属于 TypeScript 编译输出，必须明确进入生产产物。实现需确保 `apps/server/package.json` 的发布文件规则、Dockerfile 的 `pnpm deploy` 产物或显式复制步骤包含整个 `drizzle/` 目录。
- 验收必须检查最终的 `runtime-server/drizzle`（或实际运行目录中的等价路径）存在，而不只是本地开发时能启动。
- CI 增加漂移检查：执行 `db:generate` 后若 `apps/server/drizzle/` 出现未提交变化则失败；同时可运行 `drizzle-kit check` 校验迁移内部一致性。

### 7. 文档与约定

- 在 `AGENTS.md` 的架构不变量中补充：数据库结构只能在 `schema.ts` 修改，变更必须通过 `db:generate` 生成并提交迁移；禁止手写启动 DDL、禁止用 `ensureSchema` 承载升级。
- 说明 `db:generate`、`db:migrate` 与启动自动迁移的职责边界，并保留“新环境零手工迁移即可启动”的既有体验。
- 本文完成后，规格状态由实现者更新；本次仅交付规格文档。

## Testing Decisions

### 测试策略

- 后端集成测试继续使用真实 PostgreSQL、Redis、BullMQ 与 Hono，不新增数据库 Fake，也不降低现有测试接缝。
- 迁移本身的验证属于基础设施测试：重点检查真实数据库上的最终结构、迁移记录、幂等性与并发行为，而不是只断言 SQL 字符串。
- 现有的 16 个使用 `ensureSchema` 的集成测试保持外部行为不变，仅替换结构初始化入口；业务断言不应因本次改动放宽。

### 必须覆盖的场景

1. **空库启动**：完全没有表的数据库执行一次迁移后，12 张表、索引、外键与 `drizzle.__drizzle_migrations` 记录全部存在。
2. **已有当前库首次接入**：先由当前发布版 bootstrap 建表，再接入迁移系统，baseline 与 legacy 迁移均不丢数据、不重复建对象，并正确记录版本。
3. **旧库升级**：旧版本表/列、缺失列及 `user_id IS NULL` 遗留数据按 legacy 迁移语义被处理，最终结构与当前 `schema.ts` 一致；真实用户拥有的数据保留。
4. **重复执行**：连续执行两次 `runMigrations` 不产生新的迁移记录、不改变数据。
5. **并发启动**：两个独立连接/进程同时调用 `runMigrations`，只有一个应用迁移，另一个等待后无错误退出。
6. **失败阻断**：迁移目录缺失或 SQL 执行失败时 runner 抛出，server/worker 不会继续开始监听/消费。
7. **Schema 漂移**：临时修改 `schema.ts` 而不生成迁移时，CI 漂移检查失败。
8. **部署产物**：生产镜像/部署目录里存在完整迁移目录，容器首次启动能完成迁移。

## Out of Scope

- 不修改任何业务表字段、约束、索引、数据模型或 Repository 查询逻辑。
- 不调整用户隔离、认证、会话数据、Token 账本、模型配置等业务语义。
- 不引入分支数据库、蓝绿迁移、在线 DDL 编排、备份平台或数据库迁移审批系统。
- 不改变 Redis、BullMQ、Pi Agent、SSE 或前端行为。
- 不重新设计种子数据、演示数据或数据回填策略；只把已存在的历史升级动作搬入一次性迁移。
- 不承诺回滚（down migration）机制；Drizzle 迁移按前向版本执行，生产回滚需由备份与人工方案处理。

## Further Notes

- 当前 `ensureSchema` 在 server 启动失败时会继续启动，这是与本次迁移改造同时修复的可靠性问题，不应作为兼容行为保留。
- 首次把已有数据库接入迁移系统前应先做一次数据库备份；baseline 虽然幂等，legacy 迁移仍包含当前版本已有的清理语义。
- 迁移文件中的 SQL 是审计对象：普通结构迁移由工具生成后人工审查，自定义数据迁移必须写清影响范围、前置条件与不可逆后果。
- 本规格只解决“结构定义与迁移执行”的重复造轮子问题，不触碰上一轮审计中 HTML 解析、SSRF 防护与测试 LLM 流协议等其他事项。
