# 01: 轻量邮箱密码认证与加密密钥基础设施闭环

**What to build:** 为 CodeTutor 建立最小可用的邮箱 + 密码认证闭环与全局强制的加密主密钥校验。所有环境启动时强制校验 `APP_ENCRYPTION_KEY`（32 字节 hex/base64，缺失或非法直接启动失败），并提供基于 Node 内置 `crypto` 的 AES-256-GCM 加解密能力与 `scrypt` 密码哈希能力。数据库幂等新增 `users` 与 `user_sessions`（仅存 Token SHA-256 哈希），后端暴露注册、登录、退出与当前用户查询接口并签发 `HttpOnly; SameSite=Lax` Cookie（HTTPS / 反代 HTTPS 下自动 `Secure`），同时将 `/api/*` CORS 策略调整为安全支持 `credentials`。前端保持 `/` 内置只读示例免登录可用，并在侧边栏底部账号区提供「登录 / 注册」弹窗以及独立的 `/login` 路由，完成注册、登录、刷新保活与退出登录的完整体验。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] 后端所有环境启动均强制校验 `APP_ENCRYPTION_KEY`（32 字节 hex 或 base64），缺失或格式非法直接报错退出；同步更新环境变量示例、Compose 编排与后端测试 harness
- [x] 提供 AES-256-GCM 随机 IV 加解密工具（序列化包含版本、IV、authTag 与密文）以及 `crypto.scrypt` 随机盐 + `timingSafeEqual` 密码哈希校验工具
- [x] 数据库幂等创建 `users`（邮箱统一 `trim` + 小写唯一索引）与 `user_sessions`（`token_hash` 唯一索引 + `expires_at` 30 天 + 外键级联删除）
- [x] `POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me` 全线可用：重复邮箱返回 `409`，弱密码（< 8 位）返回校验错误，登录失败统一返回 `401` 不泄露账号是否存在，退出立即删除服务端 Session 并清除 Cookie
- [x] `/api/health` 保持匿名可访问；`/api/*` CORS 策略支持安全的 Cookie credentials（不再无条件使用 `origin: '*'`）
- [x] 前端左侧栏底部提供轻量账号区与「登录 / 注册」弹窗，同时新增支持站内安全 `?redirect=` 回跳的 `/login` 路由；未登录仍可浏览 `/` 只读内置示例
- [x] 后端集成测试覆盖密钥缺失启动失败、注册/登录/退出/吊销/Cookie 属性及库内无明文密码与无原始 Token；前端 E2E 覆盖弹窗与 `/login` 注册、登录、刷新保活与退出
