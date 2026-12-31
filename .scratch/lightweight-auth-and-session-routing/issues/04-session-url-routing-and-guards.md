# 04: 会话路由 `/sessions/$sessionId` 定位与鉴权守卫

**What to build:** 为每个个人学习会话建立独立前端 URL `/sessions/$sessionId`，使新建、切换、刷新、浏览器前进/后退与地址栏完全同步。未登录访问 `/`（及 `/?demo=...`）仍可浏览只读内置示例，但直访 `/sessions/$sessionId` 会跳转至 `/login`（支持站内安全回跳）。已登录首屏进入 `/` 且无 `?demo=` 时自动定位到最近一条 `/sessions/$sessionId`（无历史会话则停留在 `/` 空态）；删除当前正在查看的会话后一律回到 `/` 且不立即再次重定向到其他会话。同时更新受影响的 E2E 网络 stub 与用例，确保全套 E2E 绿灯。

**Blocked by:** 01: 轻量邮箱密码认证与加密密钥基础设施闭环, 03: 会话/课件/活教材/账本用户隔离与明文 Key 链路收敛

**Status:** done

- [x] 新增 `/sessions/$sessionId` 前端路由并与工作台上下文双向同步：新建/点击历史会话时 URL 同步切换，直接打开或刷新 `/sessions/$sessionId` 时精准加载对应会话，浏览器前进/后退可切换会话
- [x] 访问不存在或无权查看的 `/sessions/$sessionId`（后端返回 `404`）时展示友好的会话未找到提示并提供返回入口
- [x] 根路径 `/` 行为符合约定：未登录展示内置只读示例；已登录且带 `?demo=<id>` 展示对应示例；已登录首屏直访 `/` 且无 `?demo=` 时，若有历史会话则自动跳转至最近 `/sessions/$sessionId`，无历史会话则停留 `/` 空态
- [x] 删除当前激活的 `/sessions/$sessionId` 会话后一律跳转回 `/`，且当次跳转不会立即自动跳往另一条历史会话
- [x] 未登录直访 `/sessions/$sessionId` 自动重定向至 `/login?redirect=/sessions/<sessionId>`，登录成功后安全回跳（严格校验站内相对路径防开放重定向）
- [x] 收到 `lab_generated` SSE 事件时适配 `/sessions/$sessionId` 路由，不再错误跳回裸 `/`
- [x] Playwright E2E 覆盖切换/新建 URL 同步、刷新精准恢复、前进/后退、删除当前会话回 `/`、已登录 `/` 首屏定位、`?demo=` 豁免、未登录直访跳 `/login` 以及 `404` 会话兜底，并更新既有 E2E 用例通过全部检查
