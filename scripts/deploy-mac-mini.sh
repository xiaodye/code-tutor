#!/usr/bin/env bash
set -euo pipefail

# macOS 上 docker / brew 位于 /usr/local/bin 或 /opt/homebrew/bin，非登录 SSH shell 可能不含它们。
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
EXPECTED_SHA="${1:-${EXPECTED_SHA:-}}"
WEB_PORT="${WEB_PORT:-7303}"
BASE_URL="${BASE_URL:-http://127.0.0.1:${WEB_PORT}}"
HEALTH_URL="${BASE_URL}/api/health"
WEB_URL="${BASE_URL}/"

cd "${REPO_DIR}"

# 非交互 SSH 下，Docker 配置里的 credsStore=osxkeychain 在拉取公开镜像时会触发钥匙串锁定报错。
# 未显式指定 DOCKER_CONFIG 时构造临时目录：保留 contexts/buildx 等配置，仅移除 credsStore。
TMP_DOCKER_CONFIG=""
cleanup_docker_config() {
  if [ -n "${TMP_DOCKER_CONFIG}" ] && [ -d "${TMP_DOCKER_CONFIG}" ]; then
    rm -rf "${TMP_DOCKER_CONFIG}"
  fi
}
trap cleanup_docker_config EXIT

if [ -z "${DOCKER_CONFIG:-}" ] && [ -f "${HOME}/.docker/config.json" ] && grep -q '"credsStore"[[:space:]]*:[[:space:]]*"osxkeychain"' "${HOME}/.docker/config.json"; then
  TMP_DOCKER_CONFIG="$(mktemp -d)"
  python3 - "${HOME}/.docker/config.json" "${TMP_DOCKER_CONFIG}/config.json" <<'PY'
import json, pathlib, sys
src, dst = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
cfg = json.loads(src.read_text())
cfg.pop("credsStore", None)
cfg.pop("credHelpers", None)
auths = cfg.get("auths") if isinstance(cfg.get("auths"), dict) else {}
for registry in ("https://index.docker.io/v1/", "ghcr.io", "ghcr.1ms.run", "docker.1ms.run"):
    auths.setdefault(registry, {})
cfg["auths"] = auths
dst.write_text(json.dumps(cfg, indent=2))
PY
  for subdir in contexts buildx cli-plugins; do
    if [ -e "${HOME}/.docker/${subdir}" ]; then
      ln -s "${HOME}/.docker/${subdir}" "${TMP_DOCKER_CONFIG}/${subdir}"
    fi
  done
  export DOCKER_CONFIG="${TMP_DOCKER_CONFIG}"
fi

# 首次部署自动生成生产 .env（仅本机可读），后续部署复用同一数据库密码。
if [ ! -f ".env" ]; then
  umask 077
  cat > .env <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 24)
# 国内网络使用 npm 镜像源；如镜像不可用可改为 https://registry.npmjs.org
NPM_REGISTRY=${NPM_REGISTRY:-https://registry.npmmirror.com}
# 国内 Docker 镜像站；SearXNG 官方镜像体积较大，使用下载更快的国内镜像
SEARXNG_IMAGE=${SEARXNG_IMAGE:-docker.m.daocloud.io/searxng/searxng:latest}
EOF
  chmod 600 .env
  echo "==> Created ${REPO_DIR}/.env with a random PostgreSQL password"
fi

if ! grep -qE '^POSTGRES_PASSWORD=.+' .env; then
  echo "::warning::.env 未设置 POSTGRES_PASSWORD，将使用 compose 默认值 warm-tutor（仅建议本地使用）"
fi

CURRENT_SHA="$(git rev-parse HEAD 2>/dev/null || echo 'unknown')"
echo "==> Deploying warm-tutor @ ${CURRENT_SHA}"
if [ -n "${EXPECTED_SHA}" ] && [ "${CURRENT_SHA}" != "${EXPECTED_SHA}" ]; then
  echo "WARNING: Checked-out HEAD (${CURRENT_SHA}) differs from triggering SHA (${EXPECTED_SHA})"
fi

echo "==> Building and restarting containers (gateway / web / server / worker)"
docker compose --profile deploy up -d --build --remove-orphans
# server/web 重建后容器 IP 会变化，Nginx 在启动时解析 upstream 域名；重启 gateway 刷新 DNS。
docker compose --profile deploy restart gateway

echo "==> Waiting for ${HEALTH_URL} and ${WEB_URL} to report healthy..."
for i in $(seq 1 60); do
  if RESP="$(curl -fsS --connect-timeout 3 --max-time 5 "${HEALTH_URL}" 2>/dev/null)"; then
    if printf '%s' "${RESP}" | grep -q '"status":"ok"'; then
      WEB_OUT="$(curl -sS --connect-timeout 3 --max-time 5 -w '\n%{http_code}' "${WEB_URL}" 2>/dev/null || true)"
      WEB_CODE="${WEB_OUT##*$'\n'}"
      WEB_HTML="${WEB_OUT%$'\n'*}"
      if [ "${WEB_CODE}" = "200" ] && printf '%s' "${WEB_HTML}" | grep -qi '<html'; then
        echo "==> Service healthy after $((i * 2))s:"
        echo "${RESP}"
        exit 0
      fi
    fi
  fi
  sleep 2
done

echo "::error::warm-tutor failed health check after 120s"
docker compose --profile deploy ps -a || true
docker compose --profile deploy logs --tail=80 gateway web server worker || true
exit 1
