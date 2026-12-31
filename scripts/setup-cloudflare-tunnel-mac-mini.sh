#!/usr/bin/env bash
set -euo pipefail

# 在 Mac Mini 上一次性创建并常驻一个「本地配置」Cloudflare Tunnel。
# 已有 tunnel 为 dashboard 远程托管模式，无法用 CLI 追加 ingress；因此为本项目单独建一条。
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"

TUNNEL_NAME="${TUNNEL_NAME:-code-tutor}"
TUNNEL_HOSTNAME="${TUNNEL_HOSTNAME:-tutor.x-pages.cc.cd}"
ORIGIN_URL="${ORIGIN_URL:-http://127.0.0.1:7303}"
CLOUDFLARED="${CLOUDFLARED:-/opt/homebrew/bin/cloudflared}"
CLOUDFLARED_DIR="${HOME}/.cloudflared"
CERT_PATH="${CLOUDFLARED_DIR}/cert.pem"
CONFIG_PATH="${CLOUDFLARED_DIR}/${TUNNEL_NAME}.yml"
LABEL="com.cloudflare.cloudflared.${TUNNEL_NAME}"
PLIST_PATH="${HOME}/Library/LaunchAgents/${LABEL}.plist"
DOMAIN_GUI="gui/$(id -u)"

if [ ! -f "${CERT_PATH}" ]; then
  echo "::error::缺少 ${CERT_PATH}，请先执行 cloudflared tunnel login 完成域名授权。" >&2
  exit 1
fi

mkdir -p "${CLOUDFLARED_DIR}" "${HOME}/Library/LaunchAgents" "${HOME}/Library/Logs"
chmod 700 "${CLOUDFLARED_DIR}"

find_tunnel_id() {
  "${CLOUDFLARED}" tunnel list --output json | python3 -c '
import json, sys
name = sys.argv[1]
for tunnel in json.load(sys.stdin) or []:
    if tunnel.get("name") == name and tunnel.get("deleted_at", "").startswith("0001-01-01"):
        print(tunnel["id"])
        break
' "${TUNNEL_NAME}"
}

TUNNEL_ID="$(find_tunnel_id)"
if [ -z "${TUNNEL_ID}" ]; then
  echo "==> Creating tunnel ${TUNNEL_NAME}"
  "${CLOUDFLARED}" tunnel create "${TUNNEL_NAME}"
  TUNNEL_ID="$(find_tunnel_id)"
fi
if [ -z "${TUNNEL_ID}" ]; then
  echo "::error::无法获取 tunnel ${TUNNEL_NAME} 的 ID" >&2
  exit 1
fi

CREDENTIALS_PATH="${CLOUDFLARED_DIR}/${TUNNEL_ID}.json"
if [ ! -f "${CREDENTIALS_PATH}" ]; then
  echo "::error::缺少 tunnel 凭据文件 ${CREDENTIALS_PATH}" >&2
  exit 1
fi

cat > "${CONFIG_PATH}" <<EOF
tunnel: ${TUNNEL_ID}
credentials-file: ${CREDENTIALS_PATH}

ingress:
  - hostname: ${TUNNEL_HOSTNAME}
    service: ${ORIGIN_URL}
  - service: http_status:404
EOF
chmod 600 "${CONFIG_PATH}"

echo "==> Upserting DNS route ${TUNNEL_HOSTNAME} -> ${TUNNEL_NAME}"
"${CLOUDFLARED}" tunnel route dns --overwrite-dns "${TUNNEL_NAME}" "${TUNNEL_HOSTNAME}"

cat > "${PLIST_PATH}" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${CLOUDFLARED}</string>
    <string>--no-autoupdate</string>
    <string>--config</string>
    <string>${CONFIG_PATH}</string>
    <string>tunnel</string>
    <string>run</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>${HOME}/Library/Logs/cloudflared-${TUNNEL_NAME}.out.log</string>
  <key>StandardErrorPath</key>
  <string>${HOME}/Library/Logs/cloudflared-${TUNNEL_NAME}.err.log</string>
</dict>
</plist>
EOF

echo "==> Loading LaunchAgent ${LABEL}"
launchctl bootout "${DOMAIN_GUI}/${LABEL}" 2>/dev/null || true
launchctl bootstrap "${DOMAIN_GUI}" "${PLIST_PATH}"
launchctl enable "${DOMAIN_GUI}/${LABEL}" 2>/dev/null || true
launchctl kickstart -k "${DOMAIN_GUI}/${LABEL}"

echo "==> Tunnel ready: https://${TUNNEL_HOSTNAME} -> ${ORIGIN_URL}"
