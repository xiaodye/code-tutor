#!/usr/bin/env bash
set -euo pipefail

# 复用 Mac Mini 上已有的 dashboard 远程托管隧道（默认 Mac-mini-m4），
# 只通过 tunnel 配置 API 追加本项目的一条 ingress，并更新 DNS CNAME。
# 不新建隧道、不写 LaunchAgent；原有 ssh/monitor/app/s3/etf 路由保持不变。
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"

TUNNEL_NAME="${TUNNEL_NAME:-Mac-mini-m4}"
TUNNEL_HOSTNAME="${TUNNEL_HOSTNAME:-tutor.x-pages.cc.cd}"
ORIGIN_URL="${ORIGIN_URL:-http://127.0.0.1:7303}"
CLOUDFLARED="${CLOUDFLARED:-/opt/homebrew/bin/cloudflared}"
CERT_PATH="${HOME}/.cloudflared/cert.pem"
# 优先使用 macOS 自带 Python（证书链完整）；Homebrew 的 python3 可能缺少本地根证书。
if [ -x /usr/bin/python3 ]; then
  PYTHON_BIN="${PYTHON_BIN:-/usr/bin/python3}"
else
  PYTHON_BIN="${PYTHON_BIN:-python3}"
fi

if [ ! -f "${CERT_PATH}" ]; then
  echo "::error::缺少 ${CERT_PATH}，请先执行 cloudflared tunnel login 完成域名授权。" >&2
  exit 1
fi

TUNNEL_ID="$("${CLOUDFLARED}" tunnel list --output json | "${PYTHON_BIN}" -c '
import json, sys
name = sys.argv[1]
for tunnel in json.load(sys.stdin) or []:
    if tunnel.get("name") == name and tunnel.get("deleted_at", "").startswith("0001-01-01"):
        print(tunnel["id"])
        break
' "${TUNNEL_NAME}")"
if [ -z "${TUNNEL_ID}" ]; then
  echo "::error::未找到现有 tunnel ${TUNNEL_NAME}" >&2
  exit 1
fi

echo "==> Upserting ingress ${TUNNEL_HOSTNAME} -> ${ORIGIN_URL} on tunnel ${TUNNEL_NAME} (${TUNNEL_ID})"
"${PYTHON_BIN}" - "${CERT_PATH}" "${TUNNEL_ID}" "${TUNNEL_HOSTNAME}" "${ORIGIN_URL}" <<'PY'
import base64
import datetime
import json
import pathlib
import re
import sys
import urllib.request

cert_path, tunnel_id, hostname, service = sys.argv[1:5]
html = pathlib.Path(cert_path).read_text()
match = re.search(
    r"-----BEGIN ARGO TUNNEL TOKEN-----\s*(.*?)\s*-----END ARGO TUNNEL TOKEN-----",
    html,
    re.S,
)
if not match:
    raise SystemExit("cert.pem 中未找到 ARGO TUNNEL TOKEN")
token = json.loads(base64.b64decode("".join(match.group(1).split())))
base = (
    "https://api.cloudflare.com/client/v4/accounts/"
    + token["accountID"]
    + "/cfd_tunnel/"
    + tunnel_id
    + "/configurations"
)
headers = {
    "Authorization": "Bearer " + token["apiToken"],
    "Content-Type": "application/json",
}

with urllib.request.urlopen(urllib.request.Request(base, headers=headers), timeout=20) as response:
    current = json.loads(response.read())
if not current.get("success"):
    raise SystemExit(f"读取隧道配置失败: {current}")

result = current["result"]
config = result["config"]
ingress = list(config.get("ingress", []))
existing_index = next(
    (i for i, rule in enumerate(ingress) if rule.get("hostname") == hostname),
    None,
)
if existing_index is not None and ingress[existing_index].get("service") == service:
    print("ingress 已存在且指向相同服务，跳过更新")
else:
    backup_dir = pathlib.Path.home() / ".cloudflared" / "backups"
    backup_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    backup = backup_dir / (
        f"{tunnel_id}-{datetime.datetime.now().strftime('%Y%m%d%H%M%S')}.json"
    )
    backup.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    backup.chmod(0o600)

    if existing_index is not None:
        ingress[existing_index]["service"] = service
    else:
        catch_all_index = next(
            (
                i
                for i, rule in enumerate(ingress)
                if not rule.get("hostname")
                and str(rule.get("service", "")).startswith("http_status:")
            ),
            len(ingress),
        )
        ingress.insert(catch_all_index, {"hostname": hostname, "service": service})
    config["ingress"] = ingress
    request = urllib.request.Request(
        base,
        data=json.dumps({"config": config}).encode(),
        headers=headers,
        method="PUT",
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        updated = json.loads(response.read())
    if not updated.get("success"):
        raise SystemExit(f"更新隧道配置失败: {updated}")
    print("已备份原配置到:", backup)
    print("已更新隧道配置版本:", updated["result"].get("version"))
    for rule in updated["result"]["config"]["ingress"]:
        print(" ", rule.get("hostname"), "->", rule.get("service"))
PY

echo "==> Upserting DNS route ${TUNNEL_HOSTNAME} -> ${TUNNEL_NAME}"
"${CLOUDFLARED}" tunnel route dns --overwrite-dns "${TUNNEL_NAME}" "${TUNNEL_HOSTNAME}"

echo "==> Tunnel route ready: https://${TUNNEL_HOSTNAME} -> ${ORIGIN_URL}"
