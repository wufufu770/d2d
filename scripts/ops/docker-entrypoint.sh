#!/usr/bin/env bash
# d2d 容器入口（PID 1 薄 wrapper）：真正的全栈启动逻辑唯一在 ops/start-all.sh，
# 本脚本只补容器缺的三件事，不复制启动命令：
#   ① host-token：镜像构建期已删 baked token；运行时 P2P_HOST_TOKEN 未设且 token
#      文件缺失时现场生成一个随机 token（与 install.sh 同法），防多容器共享同一 token；
#   ② /data 配置播种：构建期模板在 /root/.d2d-data/config，运行时 D2D_DATA_DIR=/data
#      为空卷时仅缺失项补一份（model-policies.json / notify.json），已有配置绝不覆盖；
#   ③ 前台守候：source ops/start-all.sh 使各服务成为本进程子进程，wait -n 任一
#      服务退出即结束容器（供 docker restart 接管）；SIGTERM/SIGINT 时复用
#      start-all.sh 的 stop_graceful 优雅停机（graphd 持 WAL，禁 kill -9，见 #14）。
# cdp-proxy 缺省关闭（D2D_CDP=0，slim 镜像无 chrome）；-e D2D_CDP=1 且装好 chromium 可开。
# 环境 seam：REPO_DIR（缺省 /d2d）、BUILD_DATA_DIR（缺省 /root/.d2d-data）、
# D2D_DATA_DIR（缺省 /data）。
set -euo pipefail

REPO_DIR="${REPO_DIR:-/d2d}"
BUILD_DATA_DIR="${BUILD_DATA_DIR:-/root/.d2d-data}"
D2D_DATA_DIR="${D2D_DATA_DIR:-/data}"
export D2D_DATA_DIR
TOKEN_FILE="${HOME:-/root}/.config/d2d/host-token"

# ① host-token：P2P_HOST_TOKEN 环境变量优先（start-all.sh 同口径）；否则文件须存在
if [ -z "${P2P_HOST_TOKEN:-}" ] && [ ! -f "$TOKEN_FILE" ]; then
  mkdir -p "$(dirname "$TOKEN_FILE")"
  head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$TOKEN_FILE"
  chmod 600 "$TOKEN_FILE"
  echo "host-token 已现场生成 → $TOKEN_FILE（容器重建会换新；要固定请 -e P2P_HOST_TOKEN 或挂载 token 文件）"
fi

# ② /data 配置播种（仅缺失时；已有配置绝不覆盖）
mkdir -p "$D2D_DATA_DIR/config"
for _cfg in model-policies.json notify.json; do
  if [ ! -f "$D2D_DATA_DIR/config/$_cfg" ] && [ -f "$BUILD_DATA_DIR/config/$_cfg" ]; then
    cp "$BUILD_DATA_DIR/config/$_cfg" "$D2D_DATA_DIR/config/$_cfg"
    echo "配置已播种 → $D2D_DATA_DIR/config/$_cfg（模板；按需编辑）"
  fi
done

# ③ 前台守候：source 使服务成为本进程子进程；stop_graceful 由 start-all.sh 定义
# shellcheck disable=SC1091
source "$REPO_DIR/ops/start-all.sh"

stop_all_graceful() {
  stop_graceful "graphd/app.py"
  stop_graceful "gateway/egress-gateway.mjs"
  stop_graceful "gateway/oast.mjs"
  stop_graceful "browser/cdp-proxy.mjs"
  stop_graceful "dsh --profile web"
}
trap 'stop_all_graceful; exit 0' TERM INT

# 任一服务退出即结束容器（docker restart 策略接管重启）；全活则一直守候
wait -n
echo "d2d 全栈有服务退出，容器结束" >&2
stop_all_graceful || true
exit 1
