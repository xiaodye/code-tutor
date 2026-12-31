# 部署到 Mac Mini（GitHub Actions + Tailscale + Cloudflare Tunnel）

生产环境运行在 `sens-mac-mini`（Tailscale `100.100.1.88`，用户 `lansen`）。
代码合并到 `main` 后，GitHub Actions 经 Tailscale 登录 Mac Mini，在部署目录执行
`git pull --ff-only`，再由 `scripts/deploy-mac-mini.sh` 在本机用 Docker Compose 重建并验收。
公网入口由 Mac Mini 上常驻的 `cloudflared` 经 Cloudflare Tunnel 指向本机回环端口。

```
GitHub Actions (ubuntu-latest)
  ├─ 校验：lint / format / typecheck / build / 后端集成测试
  └─ deploy（仅 main）
       └─ Tailscale + SSH → Mac Mini ~/apps/warm-tutor
            └─ bash scripts/deploy-mac-mini.sh <SHA>
                 └─ docker compose --profile deploy up -d --build
                      ├─ gateway (nginx) 127.0.0.1:7303
                      │    ├─ /api/*  → server:3001 (Hono)
                      │    └─ /*      → web:3000   (Nitro SSR)
                      ├─ server / worker 共用 warm-tutor-app 镜像
                      ├─ postgres / redis / searxng（仅内部网络 + 127.0.0.1 回环映射）
                      └─ cloudflared → https://tutor.x-pages.cc.cd → 127.0.0.1:7303
```

## CI/CD 行为

- PR / main push / 手动触发：`check-and-build`（lint、format、typecheck、build）与
  `server-integration`（真实 PostgreSQL + Redis 的后端集成测试）。
- **Playwright E2E 不进入 CI/CD**：浏览器与依赖下载体积大、在国内 runner 上耗时且不稳定，
  改为本地按需执行 `pnpm test:e2e`。E2E 的 API 边界桩见 `apps/web/e2e/stub-api.mjs`。
- `main` push 或手动触发 `workflow_dispatch`：上述两个 job 通过后自动部署。
- 部署期间同一时刻只允许一个 `deploy-mac-mini` 任务，避免连续合并并发构建。
- CD 会在 Mac Mini 上用 `nohup` 后台执行部署并轮询退出状态，避免长时间构建期间 SSH 连接被断开；
  构建日志与退出码分别写入 `/tmp/warm-tutor-deploy.log` 和 `/tmp/warm-tutor-deploy.exit`。
- 生产数据保存在 Docker 卷 `warm-tutor_pgdata`、`warm-tutor_redisdata`，重建镜像不会丢失。

## 一次性环境准备（已完成，供迁移/重建参考）

### 1. Mac Mini

- Docker Desktop（Apple Silicon）、Node 22、Tailscale、`cloudflared` 均已安装并常驻。
- 登录用户需开启自动登录，`cloudflared` 以该用户的 LaunchAgent 运行。
- 部署目录：

```bash
mkdir -p ~/apps
git clone git@github.com:xiaodye/warm-tutor.git ~/apps/warm-tutor
```

> 部署目录为 `~/apps/warm-tutor`（CI 中 `MAC_MINI_DEPLOY_DIR` 的默认值为 `apps/warm-tutor`），从旧路径迁移见下方[一次性迁移步骤](#从旧品牌部署迁移一次性仅既有-mac-mini-环境)。

- 已把 GitHub Actions 部署公钥加入 Mac Mini 的 `~/.ssh/authorized_keys`。
  部署使用密钥 `~/.ssh/deploy_macmini`，与参考项目相同。

### 2. GitHub 仓库 Secrets

在 `Settings → Secrets and variables → Actions` 配置：

| Secret | 说明 |
| --- | --- |
| `TS_OAUTH_CLIENT_ID` | Tailscale OAuth client ID（带 `tag:ci`） |
| `TS_OAUTH_SECRET` | Tailscale OAuth client secret |
| `MAC_MINI_HOST` | `100.100.1.88` |
| `MAC_MINI_USER` | `lansen` |
| `MAC_MINI_SSH_KEY` | 部署私钥 `~/.ssh/deploy_macmini` 的完整内容 |
| `MAC_MINI_SSH_KNOWN_HOSTS` | 可选，Mac Mini 的 known_hosts 记录 |
| `MAC_MINI_DEPLOY_DIR` | 可选，默认 `apps/warm-tutor` |

Tailscale ACL 需允许 `tag:ci` 访问 Mac Mini 的 22 端口。

### 3. Cloudflare Tunnel

Mac Mini 上已有 dashboard 远程托管的 `Mac-mini-m4` tunnel（LaunchDaemon 常驻，承载
`ssh`、`monitor`、`app`、`s3`、`etf` 等路由）。本项目直接复用该 tunnel，只通过
Cloudflare tunnel 配置 API 追加一条 `tutor.x-pages.cc.cd -> http://127.0.0.1:7303`，
不新建 tunnel、不新增 LaunchAgent。脚本会先备份现有配置，再幂等更新 ingress 与 DNS：

```bash
cd ~/apps/warm-tutor
bash scripts/setup-cloudflare-tunnel-mac-mini.sh
# 可选覆盖：TUNNEL_HOSTNAME=tutor.example.com ORIGIN_URL=http://127.0.0.1:7303 ...
```

统一后的 ingress：

```text
ssh.x-pages.cc.cd      -> ssh://127.0.0.1:22
monitor.x-pages.cc.cd  -> http://127.0.0.1:8090
app.x-pages.cc.cd      -> http://127.0.0.1:7302
s3.x-pages.cc.cd       -> http://127.0.0.1:7313
etf.x-pages.cc.cd      -> http://127.0.0.1:8765
tutor.x-pages.cc.cd    -> http://127.0.0.1:7303
*                      -> http_status:404
```

脚本通过 `~/.cloudflared/cert.pem` 中的账号级 tunnel API token 读取和更新现有配置，
原配置备份在 `~/.cloudflared/backups/`。

隧道只监听回环端口，不直接暴露 Postgres/Redis/SearXNG；公网访问走 Cloudflare 的 HTTPS。
如需访问控制，可在 Cloudflare Zero Trust 中给该 hostname 加 Access 策略。

### 4. 生产 `.env`

首次执行部署脚本会自动生成 `~/apps/warm-tutor/.env`（权限 600）：

```dotenv
POSTGRES_PASSWORD=<随机值>
NPM_REGISTRY=https://registry.npmmirror.com
SEARXNG_IMAGE=docker.m.daocloud.io/searxng/searxng:latest
```

已有 `.env` 不会被覆盖。后续如需切换 npm 源可把 `NPM_REGISTRY` 改为
`https://registry.npmjs.org`。Compose 内数据库连接地址由 compose 强制覆盖为容器网络地址，
`.env` 中的本地开发 `DATABASE_URL` 不会影响部署。

构建下载统一走国内链路：npm 依赖使用 `.env` 中的 `NPM_REGISTRY`（默认
`https://registry.npmmirror.com`）；Mac Mini 的 Docker Desktop 已配置
`https://docker.1ms.run/` registry mirror，`node:22-alpine`、`nginx:1.27-alpine`、
`postgres:17-alpine`、`redis:7-alpine` 已在本机缓存。SearXNG 通过可覆盖的
`SEARXNG_IMAGE` 使用下载更快的 `docker.m.daocloud.io`，不消耗代理流量。

## 从旧品牌部署迁移（一次性，仅既有 Mac Mini 环境）

本次更名同时更改了部署目录、数据库角色/库名、容器名与 Docker 卷名。**已有 Mac Mini 部署必须在合并 PR 前完成迁移**；否则 CD 会启动一套全新的空数据库卷。整个迁移期间服务停机，迁移前先备份。

```bash
ssh macmini

# 1. 备份旧库（旧容器仍在运行）
mkdir -p ~/backups
docker exec codetutor-postgres pg_dump -U codetutor -d codetutor > ~/backups/codetutor-$(date +%F).sql

# 2. 停止旧栈（只移除容器，保留旧卷）
cd ~/apps/code-tutor
docker compose --profile deploy down

# 3. 用新名字创建卷并复制旧数据（--user root 以保留文件所有者与权限）
docker volume create warm-tutor_warm-tutor_pgdata
docker volume create warm-tutor_warm-tutor_redisdata
docker run --rm --user root --entrypoint sh \
  -v code-tutor_codetutor_pgdata:/from -v warm-tutor_warm-tutor_pgdata:/to \
  postgres:17-alpine -c 'cp -a /from/. /to/'
docker run --rm --user root --entrypoint sh \
  -v code-tutor_codetutor_redisdata:/from -v warm-tutor_warm-tutor_redisdata:/to \
  postgres:17-alpine -c 'cp -a /from/. /to/'

# 4. 移动部署目录
cd ~/apps && mv code-tutor warm-tutor

# 5. 临时启动 PostgreSQL，完成数据库与角色改名
docker run -d --name warm-tutor-pg-migrate \
  -v warm-tutor_warm-tutor_pgdata:/var/lib/postgresql/data postgres:17-alpine
until docker exec warm-tutor-pg-migrate pg_isready -U codetutor -d postgres >/dev/null 2>&1; do sleep 1; done
docker exec warm-tutor-pg-migrate psql -U codetutor -d postgres \
  -c 'ALTER DATABASE codetutor RENAME TO "warm-tutor";'
docker exec warm-tutor-pg-migrate psql -U codetutor -d postgres \
  -c 'CREATE ROLE warm_tutor_migrator LOGIN SUPERUSER;'
# PostgreSQL 不允许会话用户给自己改名，因此用临时超级用户执行 ALTER ROLE
docker exec warm-tutor-pg-migrate psql -U warm_tutor_migrator -d postgres \
  -c 'ALTER ROLE codetutor RENAME TO "warm-tutor";'
docker exec warm-tutor-pg-migrate psql -U warm-tutor -d postgres \
  -c 'DROP ROLE warm_tutor_migrator;'
docker stop warm-tutor-pg-migrate && docker rm warm-tutor-pg-migrate
```

随后：

1. 若 GitHub Secrets 中显式设置了 `MAC_MINI_DEPLOY_DIR`，改为 `apps/warm-tutor`（未设置时使用新默认值）。
2. 合并 PR，等待 CD 在 `~/apps/warm-tutor` 从 `main` 完成构建与健康检查。
3. 验收无误后再删除旧卷：`docker volume rm code-tutor_codetutor_pgdata code-tutor_codetutor_redisdata`。

> 若旧 `.env` 曾显式设置 `POSTGRES_USER` 或 `POSTGRES_DB`，需同步改为 `warm-tutor`；`POSTGRES_PASSWORD` 保持不变。上面按旧目录名前缀 `code-tutor_codetutor_*` 引用旧卷，如实际名称不同请先 `docker volume ls` 确认。

## 手动部署 / 重发

```bash
# 在 GitHub 页面 Actions → CI → Run workflow，或：
gh workflow run ci.yml --ref main

# 直接登录 Mac Mini 手动执行（不经过 CI）：
ssh macmini
cd ~/apps/warm-tutor
git fetch origin main && git checkout main && git pull --ff-only origin main
bash scripts/deploy-mac-mini.sh
```

本地 E2E（可选，需要本机 Chrome 或先 `playwright install chromium`）：

```bash
pnpm test:e2e
```

## 验收

```bash
curl -fsS http://100.100.1.88:7303/api/health
curl -I https://tutor.x-pages.cc.cd/
ssh macmini 'cd ~/apps/warm-tutor && docker compose --profile deploy ps -a'
```

健康检查要求 `"status":"ok"`，首页返回 200 且包含 `<html`。

## 故障排查

- **Tailscale 连接/SSH 超时**：Mac Mini 离线、Tailscale 未运行，或 ACL 未放行 `tag:ci` → 22。
- **`git pull --ff-only` 失败**：部署目录有未提交修改或分支偏离；保持 `~/apps/warm-tutor` 在 `main` 且干净。
- **镜像构建下载慢/失败**：检查 `.env` 的 `NPM_REGISTRY`；Docker 基础镜像已预拉取
  `node:22-alpine`、`nginx:1.27-alpine`、`postgres:17-alpine`、`redis:7-alpine`。
- **Tunnel 正常但 502/404**：
  `docker compose --profile deploy ps -a` 查看 gateway/web/server 是否 healthy；
  `docker compose --profile deploy logs --tail=100 gateway web server`；
  `pgrep -fl cloudflared` 与 `/Library/Logs/com.cloudflare.cloudflared.err.log` 查看现有隧道进程。
- **`.env` 缺失 `POSTGRES_PASSWORD`**：部署脚本会告警并使用 compose 默认值，公网部署应补齐随机密码。
