#!/usr/bin/env bash

# CD 后台部署包装脚本：落盘日志与退出码，供 GitHub Actions 轮询状态。
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_FILE="${DEPLOY_LOG_FILE:-/tmp/code-tutor-deploy.log}"
STATUS_FILE="${DEPLOY_STATUS_FILE:-/tmp/code-tutor-deploy.exit}"

bash "${SCRIPT_DIR}/deploy-mac-mini.sh" "$@" > "${LOG_FILE}" 2>&1
status=$?
echo "${status}" > "${STATUS_FILE}"
exit "${status}"
