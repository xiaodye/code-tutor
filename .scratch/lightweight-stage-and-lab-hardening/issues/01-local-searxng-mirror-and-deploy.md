# 01: 本地 SearXNG 默认加速镜像配置与本地可用性验证

**What to build:** 让本地开发环境开箱即具备真实可用的自托管 SearXNG 联网搜索能力。仅将 Compose 编排中的 SearXNG 默认镜像切换为下载更快的 DaoCloud 国内加速镜像（保留环境变量覆盖能力，且不改动 PostgreSQL、Redis 等其余基础服务的镜像配置，使其继续走本机默认代理镜像），同步补充环境变量示例说明；随后直接在本地拉起 SearXNG 容器并实测 JSON 检索与后端健康探活全线连通，使本地开发不再处于联网调研降级态。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Compose 编排中仅将 SearXNG 服务的默认镜像更新为 `docker.m.daocloud.io/searxng/searxng:latest`（仍支持通过环境变量覆盖），PostgreSQL、Redis 等其余服务镜像配置保持原状不变
- [x] 环境变量示例文件同步注明 SearXNG 默认镜像与本地访问地址配置
- [x] 本机成功通过 DaoCloud 镜像拉取并启动自托管 SearXNG 容器，容器健康检查状态为 healthy
- [x] 实测本地 SearXNG JSON 搜索接口能够返回结构化非空搜索结果，且后端健康检查接口报告 SearXNG 连通正常（`searxng.ok === true`、联网调研未降级）
