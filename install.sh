#!/usr/bin/env bash
# d2d 一键安装脚本 — 实测流程固化(2026-08-31 全量重建验证; 09-01 修复 pnpm≥11 构建拦截/插件依赖/skill/网关接线)
# 用法: curl -fsSL https://raw.githubusercontent.com/wufufu770/d2d/main/install.sh | bash -s -- [目标目录]
#   或: git clone https://github.com/wufufu770/d2d && bash d2d/install.sh [目标目录]
# 环境要求: Node >= 18(24 已实测), Python >= 3.10 + pip, git
set -euo pipefail

REPO_DIR="${1:-$(pwd)}"
[ -f "$REPO_DIR/graphd/app.py" ] || { echo "✗ $REPO_DIR 不是 d2d 仓库根目录(缺 graphd/app.py)"; exit 1; }
REPO_DIR="$(cd "$REPO_DIR" && pwd)"

# 1.2: /tmp 磁盘预检 — onnxruntime-node 解包需大临时空间; /tmp 常为 512M tmpfs,
#      写爆即安装失败(首次安装直接原因)。不足 2G 时改道 $HOME 下临时目录, 不阻断安装。
_TMP_AVAIL_KB="$(df -k --output=avail /tmp 2>/dev/null | tail -1 | tr -d ' ')"
if [ -n "$_TMP_AVAIL_KB" ] && [ "$_TMP_AVAIL_KB" -lt 2097152 ]; then
  mkdir -p "$HOME/.d2d-data/tmp" "$HOME/.npm"
  export TMPDIR="$HOME/.d2d-data/tmp"
  export npm_config_cache="$HOME/.npm"
  printf '  \033[33m!\033[0m /tmp 可用仅 %sMB(<2G) — 临时目录改道 TMPDIR=%s, npm cache=%s/.npm\n' "$((_TMP_AVAIL_KB / 1024))" "$TMPDIR" "$HOME"
fi

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
D2D_DATA_DIR="${D2D_DATA_DIR:-$HOME/.d2d-data}"
D2D_HOST_TOKEN="${D2D_HOST_TOKEN:-$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')}"
GRAPHD_PORT="${GRAPHD_PORT:-8766}"
WEB_PORT="${WEB_PORT:-8899}"
PROXY_PORT="${PROXY_PORT:-18888}"
OAST_PORT="${OAST_PORT:-8890}"

step() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }

# ---------- 0. 依赖 ----------
step "检查依赖"
command -v node >/dev/null || { echo "✗ 缺 Node.js(>=18)"; exit 1; }
ok "node $(node --version)"
command -v python3 >/dev/null || { echo "✗ 缺 python3"; exit 1; }
ok "python3 $(python3 --version 2>&1 | cut -d' ' -f2)"

step "安装 dsh CLI(全局)"
# 4-3d-2 供应链钉版本: @deepseek-ai/dsh(全局 CLI 包)与插件库包 @deepseek-ai/dsh-*
# (plugin/pentest-dsh 六依赖, 精确 pin 0.3.0-rc.4)是两条独立的版本序列, 此处 PIN 与插件
# pin 对齐(npm view @deepseek-ai/dsh@0.3.0-rc.4 version 已验证存在; 不锁版新装会拉到最新
# rc)。为什么锁版本: 4-1 审计(dsh 版本调查)——本行曾未锁版, 任意上游新版本可直接进宿主;
# 4-2 审计(MCP 工具清单)——宿主 CLI 版本差异导致工具面行为漂移。已装偏斜(下方 command -v
# 短路, 只对新装生效)由 scripts/ops/verify-dsh-version.mjs 三处一致性校验如实告警(exit 1)。
# SEC-1 批(2026-12-21): 0.2.2-rc.1→0.3.0-rc.4 整体升级以清 npm audit 高危
# (undici 8.12.4 / zod 4.6.6 修复版; 0.2.x 线无补丁版), cordis 同步 4.1.0→4.2.1,
# sidebar 成对升 0.31.1→0.35.1(0.35.1 peers 钉 dsh ^0.3.0-rc.1 + cordis ^4.2.0)。
if command -v dsh >/dev/null; then
  ok "dsh 已装: $(dsh --version 2>/dev/null || echo '?')"
else
  npm install -g @deepseek-ai/dsh@0.3.0-rc.4
  ok "dsh $(dsh --version) 已安装"
fi

step "dsh 沙箱字段补丁(0908 实证: 防模型误用 sandbox_permissions 致 worker bash 全灭)"
if node "$REPO_DIR/scripts/ops/patch-dsh-tool-fs.mjs"; then
  ok "补丁就绪(dsh 升级后重跑: node scripts/ops/patch-dsh-tool-fs.mjs)"
else
  warn "补丁未生效 — 不影响安装, 首次派发前重跑上述命令即可"
fi

step "安装 LadybugDB(图数据库, graphd 依赖)"
if python3 -c "import ladybug" 2>/dev/null; then
  ok "ladybug 已装: $(python3 -c 'import ladybug, importlib.metadata as m; print(m.version("ladybug"))' 2>/dev/null || echo '?')"
else
  pip install "ladybug==0.21.2" --quiet
  ok "ladybug 0.21.2 已安装"
fi

# ---------- 1. 数据目录与令牌 ----------
step "初始化数据目录 $D2D_DATA_DIR"
mkdir -p "$D2D_DATA_DIR"/{runs,config,knowledge/inbox}
mkdir -p "$HOME/.config/d2d"
[ -f "$HOME/.config/d2d/host-token" ] || echo -n "$D2D_HOST_TOKEN" > "$HOME/.config/d2d/host-token"
ok "host-token 就绪"
if [ ! -f "$D2D_DATA_DIR/config/model-policies.json" ]; then
  cp "$REPO_DIR/config/model-policies.example.json" "$D2D_DATA_DIR/config/model-policies.json"
  warn "模型策略模板已复制 → $D2D_DATA_DIR/config/model-policies.json(须编辑; 保持占位符时 worker 会回退宿主默认模型并提示, 不会再全灭)"
else
  ok "model-policies.json 已存在, 保留"
fi
# D-6: notify 配置外置 — webhook URL 内嵌推送 token(Bark/Server酱), 绝不入库
if [ ! -f "$D2D_DATA_DIR/config/notify.json" ]; then
  cp "$REPO_DIR/config/notify.example.json" "$D2D_DATA_DIR/config/notify.json"
  ok "notify 模板 → $D2D_DATA_DIR/config/notify.json(填 webhook 后即生效)"
else
  ok "notify.json 已存在, 保留"
fi

# ---------- 2. 插件自身依赖 ----------
# link: 协议只做符号链接, pnpm 不安装 link 目标的 dependencies; 而 Node 按 symlink
# 真实路径解析依赖, profile 的 node_modules 不在解析链上 → 必须就地安装插件依赖。
step "安装插件自身依赖(pentest-dsh: dsh-tools / dsh-mcp-client)"
( cd "$REPO_DIR/plugin/pentest-dsh" && npm ci --omit=dev --no-audit --no-fund --silent 2>/dev/null ) \
  || ( cd "$REPO_DIR/plugin/pentest-dsh" && npm install --omit=dev --no-audit --no-fund )
ok "pentest-dsh 依赖就绪 — 工具面(p2p_status/p2p_graph)不再静默跳过"
# d2d-panel 仅 peerDependencies(react/cordis/better-sidebar, 由 profile 环境提供), 无需就地安装

# ---------- 3. dsh profiles ----------
step "装配 dsh profiles($DSH_HOME)"
mkdir -p "$DSH_HOME/profiles/web" "$DSH_HOME/profiles/headless"
command -v pnpm >/dev/null || npm install -g pnpm

# pnpm ≥10 默认拦截依赖的构建脚本(原生编译); node-pty(dsh 终端模拟)须放行,
# 否则 pnpm 11 直接报 ERR_PNPM_IGNORED_BUILDS 退出 1。
# allowBuilds 在 pnpm 10.5/11.x 双版本实测有效(onlyBuiltDependencies 已被 11 弃用)。
cat > "$DSH_HOME/profiles/web/pnpm-workspace.yaml" <<'EOF'
packages:
  - .

nodeLinker: hoisted
autoInstallPeers: false

allowBuilds:
  node-pty: true
EOF
cp "$DSH_HOME/profiles/web/pnpm-workspace.yaml" "$DSH_HOME/profiles/headless/pnpm-workspace.yaml"

cat > "$DSH_HOME/profiles/web/cordis.yml" <<'EOF'
# dsh profile root — an empty entry list. The tree is composed as patches:
# each bundle in package.json's dsh.profile.bundles, then cordis.patch.yml, then any
# --patch overlays. Edit cordis.patch.yml, not this file.
[]
EOF
cp "$DSH_HOME/profiles/web/cordis.yml" "$DSH_HOME/profiles/headless/cordis.yml"

# sidebar 精确 pin 消除 caret 浮动（0.35.1 peers 钉 dsh ^0.3.0-rc.1 + cordis ^4.2.0 + schemastery >=3.20.0，与 0.3.0-rc.4 基线成对实证）；成对升级见 scripts/ops/verify-dsh-version.mjs
# dsh-sidebar-leap 已移除（2026-10-26 重锁批）：0.3.2(最新) peers 钉 client-runtime ^0.1.0-rc.8，
# 被 dsh 0.2.x 宿主拒载（启动冒烟实证 "skipping profile bundle"）；上游发 0.2.x 兼容版后回加 deps+bundles 两处。
cat > "$DSH_HOME/profiles/web/package.json" <<EOF
{
  "name": "dsh-profile-web",
  "private": true,
  "dependencies": {
    "d2d-panel": "link:$REPO_DIR/plugin/d2d-panel",
    "dsh-better-sidebar": "0.35.1",
    "pentest-dsh": "link:$REPO_DIR/plugin/pentest-dsh"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "@deepseek-ai/dsh-base",
        "@deepseek-ai/dsh-web-app",
        "dsh-better-sidebar",
        "d2d-panel",
        "pentest-dsh"
      ]
    }
  }
}
EOF

# web profile 补丁: LLM 路由 — 主聊天接入你在下方 provider 模板里配置的厂商
# #2: patch 层对 settings.yaml 的 llm-pi-ai 段是整体覆盖语义 — 用户在 UI Models 页配好的
#     provider 会被静默冲掉(实证: 模型选择器瘫痪/发送框禁用)。已配置则不生成模板, 保留用户配置。
_GEN_LLM_BLOCK=1
if [ -f "$DSH_HOME/settings.yaml" ] && grep -q "llm-pi-ai" "$DSH_HOME/settings.yaml"; then
  _GEN_LLM_BLOCK=0
  warn "settings.yaml 已有 llm-pi-ai 配置(UI Models 页) — 本次不生成 provider 模板, 避免覆盖你的配置"
  warn "注意: model-policies.json 的 provider 前缀必须与你已有 provider 名一致"
fi
cat > "$DSH_HOME/profiles/web/cordis.patch.yml" <<'EOF'
# web profile 用户补丁 — 由 d2d install.sh 生成
# LLM 路由: dsh-llm-pi-ai 任意厂商接入; providers 键须与 model-policies.json 的
# "provider/" 前缀一致。apiKeyEnv 必须与你在 web UI Models 页存储的凭证引用名逐字一致,
# 否则宿主 LLM 注册表解析出零个可用模型(选择器瘫痪/发送禁用, 实证见 issue #2)。
EOF
if [ "$_GEN_LLM_BLOCK" = "1" ]; then
  cat >> "$DSH_HOME/profiles/web/cordis.patch.yml" <<'EOF'
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      # ↓ 占位示例: 换成你的厂商(改 displayName/baseURL/apiKeyEnv/models 四处),
      #   provider 键名须与 model-policies.json 的 "provider/" 前缀一致
      provider-a:
        displayName: Provider A (via pi-ai)
        apiKeyEnv: PROVIDER_A_API_KEY
        api: openai-completions
        baseURL: https://api.provider-a.example/v1
        compat:
          thinkingFormat: deepseek
          supportsDeveloperRole: false
          maxTokensField: max_tokens
        models:
          - id: model-x-fast
            name: Model X Fast
            contextWindow: 65536
            maxTokens: 8192
          - id: model-x
            name: Model X
            contextWindow: 131072
            maxTokens: 16384
      provider-b:
        displayName: Provider B (via pi-ai)
        apiKeyEnv: PROVIDER_B_API_KEY
        api: openai-completions
        baseURL: https://api.provider-b.example/v1
        compat:
          thinkingFormat: deepseek
          supportsDeveloperRole: false
          maxTokensField: max_tokens
        models:
          - id: model-y
            name: Model Y
            contextWindow: 262144
            maxTokens: 32768
          - id: model-y-large
            name: Model Y Large
            contextWindow: 1000000
            maxTokens: 32768
EOF
fi

( cd "$DSH_HOME/profiles/web" && pnpm install ) \
  || { echo "✗ web profile 装配失败(上方为 pnpm 完整输出; 常见原因: 网络/registry 权限)"; exit 1; }
ok "web profile: d2d-panel + pentest-dsh + better-sidebar 装配完成"

# 面板浏览器半(lib/client.js)是构建产物且已 gitignore — link: 依赖不触发 prepare, 此处显式构建
node "$REPO_DIR/plugin/d2d-panel/scripts/build-client.mjs" && ok "d2d-panel client 构建完成" || warn "client 构建失败 — dsh web 启动时会抛插件组合错误, 手动: node $REPO_DIR/plugin/d2d-panel/scripts/build-client.mjs"

# --- headless profile: worker 进程用(无 UI, 全权限, token 桥) ---
cat > "$DSH_HOME/profiles/headless/package.json" <<EOF
{
  "name": "dsh-profile-headless",
  "private": true,
  "dependencies": {
    "pentest-dsh": "link:$REPO_DIR/plugin/pentest-dsh"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "@deepseek-ai/dsh-base",
        "@deepseek-ai/dsh-headless",
        "pentest-dsh"
      ]
    }
  }
}
EOF
( cd "$DSH_HOME/profiles/headless" && pnpm install ) \
  || { echo "✗ headless profile 装配失败(上方为 pnpm 完整输出)"; exit 1; }

# headless 补丁: ①LLM 路由(与 web 同源) ②全权限沙箱 ③worker token 桥
cp "$DSH_HOME/profiles/web/cordis.patch.yml" "$DSH_HOME/profiles/headless/cordis.patch.yml"
cat >> "$DSH_HOME/profiles/headless/cordis.patch.yml" <<'EOF'

# 渗透 worker 需要完整网络/系统访问(目标探测 + graphd 写入);
# sandbox 与 approval 必须成对切换(单独改 sandbox 组合不出 preset → boot 报错)。
- id: sandbox-policy
  config:
    mode: !!js process.env.DSH_PERMISSION_MODE ?? 'danger-full-access'
    workspaceRoot: !!js process.cwd()
- id: approval
  config:
    policy: !!js "(process.env.DSH_PERMISSION_MODE ?? 'danger-full-access') === 'danger-full-access' ? 'never' : 'ask'"

# worker 侧 token 桥: 把 worker 进程 env 的 P2P_WORKER_TOKEN 经 shell-env 注册表
# 暴露为 DSH_ENV_P2P_WORKER_TOKEN(dsh 子进程 env 擦洗会剥掉 TOKEN 名变量)。
- insert:
    - id: pentest-worker-env
      name: pentest-dsh/worker-env
EOF
ok "headless profile: LLM 路由 + 全权限 + token 桥 装配完成"

# ---------- 4. pentest skill ----------
step "安装 pentest skill(仓库 home/.dsh/skills/pentest — 垃圾洞清单/七问验证门)"
if [ -d "$REPO_DIR/home/.dsh/skills/pentest" ]; then
  mkdir -p "$DSH_HOME/skills"
  rm -rf "$DSH_HOME/skills/pentest"
  cp -r "$REPO_DIR/home/.dsh/skills/pentest" "$DSH_HOME/skills/pentest"
  ok "skill → $DSH_HOME/skills/pentest/SKILL.md"
else
  warn "仓库缺 home/.dsh/skills/pentest(非发布树?) — 跳过"
fi

# ---------- 4.5 字典资产(资产面 P1/M3): 完整性校验 + resolver 池预热(皆非阻塞) ----------
step "字典资产校验(assets/wordlists)"
if node "$REPO_DIR/scripts/recon/wordlists.mjs" verify; then
  ok "字典 sha256 锚校验通过"
else
  warn "字典缺失/哈希不符 — bash $REPO_DIR/scripts/recon/fetch-wordlists.mjs 重下(网络可达时)"
fi
node "$REPO_DIR/scripts/recon/wordlists.mjs" refresh-resolvers \
  && ok "trickest resolver 池已缓存(24h TTL, 失败自动用可信集)" \
  || warn "resolver 池拉取失败(无网?) — DNS 爆破用仓库可信集(28 条)"

# ---------- 5. 默认模型 ----------
step "设置主聊天默认模型"
# dsh 出厂自带一个默认 provider — 只配第三方 provider key 的
# 机器上主会话可能 MISSING_CREDENTIAL。worker 不受影响(per-task 模型注入),
# 这里只把「主聊天」指到已配置路由的 provider 上。
# #2: 用户已有自己的 llm-pi-ai provider 时不改默认(避免指到不存在的 provider)。
SETTINGS="$DSH_HOME/settings.yaml"
if [ "$_GEN_LLM_BLOCK" = "0" ]; then
  ok "保留你现有的默认模型(settings.yaml 已有 llm-pi-ai 配置)"
elif [ ! -f "$SETTINGS" ]; then
  cat > "$SETTINGS" <<'EOF'
agent-default-model:
  provider: provider-a
  model: model-x
EOF
  ok "主聊天默认模型 → provider-a/model-x(占位 — 换成你在 cordis.patch.yml 接入的 provider/model)"
elif grep -q '^agent-default-model:' "$SETTINGS"; then
  warn "settings.yaml 已有 agent-default-model — 保留你的选择(若指向未配置 key 的 provider, 主聊天会 MISSING_CREDENTIAL, 改法见 README「默认模型」)"
else
  printf '\nagent-default-model:\n  provider: provider-a\n  model: model-x\n' >> "$SETTINGS"
  ok "已追加 agent-default-model → provider-a/model-x"
fi

# ---------- 6. 启动脚本 ----------
step "生成启动脚本(ops/start-all.sh)"
mkdir -p "$REPO_DIR/ops"
cat > "$REPO_DIR/ops/start-all.sh" <<EOF
#!/usr/bin/env bash
# d2d 全栈启动: graphd + egress-gateway(出网治理) + oast(带外回调) + dsh web(面板)
# API key 经环境变量注入, 不落盘。
set -euo pipefail
export DSH_HOME="\${DSH_HOME:-$DSH_HOME}"
export D2D_DATA_DIR="\${D2D_DATA_DIR:-$D2D_DATA_DIR}"
# 3.4: host-token 只运行时读 ~/.config/d2d/host-token, 永不写字面值进本文件。
export P2P_HOST_TOKEN="\${P2P_HOST_TOKEN:-\$(cat "\${HOME}/.config/d2d/host-token")}"
export P2P_GRAPHD="http://127.0.0.1:$GRAPHD_PORT"

# ↓↓↓ 按需注入你的模型 API key(与 cordis.patch.yml 的 apiKeyEnv 对应)
# export PROVIDER_A_API_KEY=sk-...
# export PROVIDER_B_API_KEY=sk-...

# #14: 优雅停止 — graphd 持 ladybug WAL（与 kuzu 同源机制）, kill -9 会丢未 checkpoint 的提交(实证全图数据丢失)。
#      先 SIGTERM 等退出(≤5s), 仍存活才 SIGKILL 兜底。
stop_graceful() {
  pkill -TERM -f "\$1" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    pgrep -f "\$1" >/dev/null 2>&1 || return 0
    sleep 0.5
  done
  pkill -KILL -f "\$1" 2>/dev/null || true
}
stop_graceful "graphd/app.py"
stop_graceful "gateway/egress-gateway.mjs"
stop_graceful "gateway/oast.mjs"
stop_graceful "browser/cdp-proxy.mjs"
stop_graceful "dsh --profile web"
sleep 1

# M8 守护自愈: preflight 三重校验(pidfile + /proc starttime + 版本握手) — 复用同版实例,
# stale 旧实例优雅接管(只杀自己人), 端口被外来者占用自动换端口; 输出 GRAPHD_URL=<url>
_GRAPHD_URL="\$(node "$REPO_DIR/scripts/ops/graphd-preflight.mjs" --repo "$REPO_DIR" --port "$GRAPHD_PORT" || true)"
export P2P_GRAPHD="\${_GRAPHD_URL##GRAPHD_URL=}"
[ -n "\$P2P_GRAPHD" ] || export P2P_GRAPHD="http://127.0.0.1:$GRAPHD_PORT"
echo "graphd → \$P2P_GRAPHD"

# V-08 出网治理网关: 连接层 scope 强制(每 30s 动态拉 Engagement.scope ∪ 静态白名单,
# 子域通配/CIDR) + per-host 令牌桶限速 + 全量请求审计(→ DATA_DIR/evidence/proxy)。
# worker 的 curl 经 http_proxy 连接层强制走网关(graphd 回环走 NO_PROXY 豁免)。
nohup node "$REPO_DIR/scripts/gateway/egress-gateway.mjs" > "$D2D_DATA_DIR/egress-gateway.log" 2>&1 &
echo "egress-gateway → http://127.0.0.1:$PROXY_PORT (pid \$!)"
export P2P_PROXY_URL="http://127.0.0.1:$PROXY_PORT"

# G2 带外回调服务(盲注自主确认): HTTP 通道; DNS 通道需公网部署(见 oast.mjs 头注释)
nohup node "$REPO_DIR/scripts/gateway/oast.mjs" > "$D2D_DATA_DIR/oast.log" 2>&1 &
echo "oast → http://127.0.0.1:$OAST_PORT (pid \$!)"
export P2P_OAST_HOST="127.0.0.1:$OAST_PORT"

# E-7 SPA 渲染面执行器(需本机 chrome, 默认不启; 启用后取消注释):
# nohup node "$REPO_DIR/scripts/gateway/spa-render.mjs" > "$D2D_DATA_DIR/spa-render.log" 2>&1 &
# export P2P_SPA_URL="http://127.0.0.1:8891"

# M5 浏览器 CDP 执行面(登录态/JS 渲染目标; 需本机 chrome) — T2-2b-3-1 常驻反转: 默认装,
# D2D_CDP=0 逃生跳过(与 validator resolveCdpChannel「缺省启用/显式 0 关」同口径);
# systemd 常驻形态见 scripts/systemd/d2d-cdp-proxy.service(安装器只装单元不拉起, 手工 enable)
# worker 经 curl 调 127.0.0.1:8893(scope 白名单 + Fetch 请求级拦截, 见 SKILL.md 第 11 节)
if [ "\${D2D_CDP:-1}" != "0" ]; then
  P2P_CDP_PROXY_PORT=8893 nohup node "$REPO_DIR/scripts/browser/cdp-proxy.mjs" > "$D2D_DATA_DIR/cdp-proxy.log" 2>&1 &
  echo "cdp-proxy → http://127.0.0.1:8893 (pid \$!)"
fi

nohup dsh --profile web --port $WEB_PORT --no-open --host 127.0.0.1 > "$D2D_DATA_DIR/dsh-web.log" 2>&1 &
echo "dsh web → http://127.0.0.1:$WEB_PORT (pid \$!)"
echo "打开浏览器 → 右侧边栏 'd2d' / 'd2d Findings' 两个 tab 即面板"
EOF
chmod +x "$REPO_DIR/ops/start-all.sh"
# 3.4 生成后自检 — start-all.sh 绝不得含 token 字面值(只允许运行时读文件):
# 若 heredoc 改动误把 $D2D_HOST_TOKEN 展开进去, 安装即失败、不落盘。
# 开放项: 已生成的旧 start-all.sh 与正在用的 live token 不在此处轮换 — 下次服务
# 重启时轮换 token 并删除旧文件(服务此刻正在跑, 绝不动 live 文件)。
if [ -n "$D2D_HOST_TOKEN" ] && grep -qF "$D2D_HOST_TOKEN" "$REPO_DIR/ops/start-all.sh"; then
  echo "✗ ops/start-all.sh 含 token 字面值(生成逻辑错误) — 已删除, 不落盘" >&2
  rm -f "$REPO_DIR/ops/start-all.sh"
  exit 1
fi
ok "ops/start-all.sh(记得填 API key)"

# ---------- 6.5 systemd 用户单元(推荐: 开机自启/与会话解耦/审计与代理随单元环境常驻) ----------
# 0906 实证: 从终端/SSH/ZCode 直启 dsh web 也能跑, 但 (a)随会话死亡 (b)无 P2P_* 环境 →
# worker 旁路 egress 强制与审计。adapter 已内置代理默认值兜底, 但调度常驻/图备份仍需单元。
step "安装 systemd 用户单元(检测到 systemd 用户会话)"
if command -v systemctl >/dev/null 2>&1 && systemctl --user show >/dev/null 2>&1; then
  mkdir -p "$HOME/.config/systemd/user"
  if [ -d "$REPO_DIR/scripts/systemd" ]; then
    _DSH_BIN="$(command -v dsh || echo '%h/.npm-global/bin/dsh')"
    for _u in "$REPO_DIR"/scripts/systemd/*.service; do
      _name="$(basename "$_u")"
      sed -e "s|%h/d2d/|$REPO_DIR/|g" -e "s|%h/.npm-global/bin/dsh|$_DSH_BIN|g" \
        "$_u" > "$HOME/.config/systemd/user/$_name"
    done
    for _t in "$REPO_DIR"/scripts/systemd/*.timer; do
      [ -e "$_t" ] || break
      _name="$(basename "$_t")"
      sed -e "s|%h/d2d/|$REPO_DIR/|g" "$_t" > "$HOME/.config/systemd/user/$_name"
    done
    systemctl --user daemon-reload
    # 已在跑的同名单元(如 start-all.sh 的 nohup 进程)不受影响 — 端口冲突时单元起不来,
    # install 不强杀已有进程; 提示后由操作者选择。
    systemctl --user enable d2d-graphd.service d2d-egress.service d2d-oast.service d2d-dsh-web.service >/dev/null 2>&1 \
      && ok "单元已安装并设为自启(d2d-graphd/egress/oast/dsh-web; spa 默认不启)"
    # E39-B1-3: 季度归档 timer(runbook-storage §一 规程定时化)
    systemctl --user enable --now d2d-archive.timer >/dev/null 2>&1 \
      && ok "季度归档 timer 已启用(d2d-archive.timer: 季度首月 1 日 03:00 EXPORT+3 份滚动)"
    if systemctl --user is-active -q d2d-graphd.service d2d-egress.service d2d-oast.service d2d-dsh-web.service 2>/dev/null; then
      ok "服务已在运行(保留现状)"
    else
      systemctl --user start d2d-graphd.service d2d-egress.service d2d-oast.service d2d-dsh-web.service 2>/dev/null \
        && ok "服务已启动(graphd/egress/oast/dsh-web)" \
        || warn "部分单元启动失败 — 多为端口被 nohup 旧进程占用: 先 bash $REPO_DIR/ops/start-all.sh 里的 stop 段清场后 systemctl --user start d2d-*"
    fi
    warn "改了 d2d 代码后必须: systemctl --user restart d2d-dsh-web.service(调度器随进程加载)"
  else
    warn "仓库缺 scripts/systemd/ 模板 — 跳过(可用 ops/start-all.sh 前台启动)"
  fi
else
  warn "无 systemd 用户会话(容器/无桌面) — 用 ops/start-all.sh 前台启动; worker 代理仍由 adapter 默认值兜底"
fi

# ---------- 7. 完整性 ----------
step "完整性校验"
if (cd "$REPO_DIR" && sha256sum -c manifest.sha256 --status 2>/dev/null); then
  ok "manifest.sha256 校验通过"
else
  # 1.3 fail-closed: 校验失败即退出安装，不再 warn 继续。
  # 两种文案的判定方法（逐文件比对 git HEAD）：
  #   - 清单过期：失败文件与 git HEAD 一致（git diff 与 git diff --cached 均静默）
  #     → 是 manifest 条目落后于已提交内容，需 regen manifest（本次安装不 regen，
  #     由协调员统一做）。
  #   - 文件被改：失败文件偏离 HEAD（被改/被删/未入库）→ 工作树被动过，安装停止。
  #   regen 口径：git -c core.quotePath=false ls-files（去 manifest 自身）全量哈希，
  #   末尾 # 开头 node_modules 钉版本段原样保留。
  #   无 .git（docker 构建上下文 .dockerignore 排除 .git，或非 git 检出）或无 git
  #   时无法区分，报通用文案，同样退出 1。
  _manifest_stale=""
  _manifest_modified=""
  _manifest_failed="$(cd "$REPO_DIR" && sha256sum -c manifest.sha256 2>&1 | grep -E ': FAILED( open or read)?$' | sed -E 's/: FAILED( open or read)?$//' || true)"
  if git -C "$REPO_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1 && [ -n "$_manifest_failed" ]; then
    while IFS= read -r _mf; do
      [ -n "$_mf" ] || continue
      if git -C "$REPO_DIR" ls-files --error-unmatch -- "$_mf" >/dev/null 2>&1 \
        && git -C "$REPO_DIR" diff --quiet -- "$_mf" \
        && git -C "$REPO_DIR" diff --cached --quiet -- "$_mf"; then
        _manifest_stale="$_manifest_stale$_mf
"
      else
        _manifest_modified="$_manifest_modified$_mf
"
      fi
    done <<< "$_manifest_failed"
  fi
  if [ -n "$_manifest_stale" ] && [ -z "$_manifest_modified" ]; then
    echo "✗ manifest 校验失败 — 清单过期：以下文件与 git HEAD 一致，但 manifest 条目哈希漂移（manifest 未随提交更新），安装已停止："
    printf '%s' "$_manifest_stale" | sed 's/^/    /'
    echo "  处理：重新生成 manifest 后重试（regen 口径：git -c core.quotePath=false ls-files，去 manifest 自身，全量哈希，末尾 # 开头 node_modules 钉版本段原样保留）"
    exit 1
  elif [ -n "$_manifest_modified" ] && [ -z "$_manifest_stale" ]; then
    echo "✗ manifest 校验失败 — 文件被改：以下文件偏离 git HEAD（被修改/删除/未入库），安装已停止："
    printf '%s' "$_manifest_modified" | sed 's/^/    /'
    echo "  处理：git status / git diff 核对改动；确认无篡改后从干净检出重装，或更新 manifest 后重试"
    exit 1
  elif [ -n "$_manifest_stale" ] || [ -n "$_manifest_modified" ]; then
    echo "✗ manifest 校验失败 — 混合：清单过期与文件被改并存，安装已停止："
    if [ -n "$_manifest_stale" ]; then
      echo "  清单过期（与 HEAD 一致，manifest 条目漂移）："
      printf '%s' "$_manifest_stale" | sed 's/^/    /'
    fi
    if [ -n "$_manifest_modified" ]; then
      echo "  文件被改（偏离 HEAD）："
      printf '%s' "$_manifest_modified" | sed 's/^/    /'
    fi
    echo "  处理：先核对文件被改项，确认无篡改后重新生成 manifest 再重试"
    exit 1
  else
    echo "✗ manifest 校验失败 — 安装已停止（无法分类：无 .git 或无失败文件清单；docker 构建上下文默认排除 .git。核对 manifest.sha256 与工作树后重试）"
    exit 1
  fi
fi

printf '\n\033[1;32m✓ 安装完成\033[0m\n\n'
cat <<EOF
下一步:
  1. 编辑 $D2D_DATA_DIR/config/model-policies.json   # 五角色 primary/backup 模型
  2. 编辑 $DSH_HOME/profiles/headless/cordis.patch.yml  # LLM provider 路由(须与上表前缀一致)
  3. 启动:  bash $REPO_DIR/ops/start-all.sh             # 先在脚本里填 API key
  4. 浏览器 http://127.0.0.1:$WEB_PORT → 右侧栏 d2d 面板
  5. 聊天输入: /pentest http://<授权目标> <scope> [instances]

详细文档: $REPO_DIR/README.md
服务管理: systemctl --user status/restart d2d-dsh-web  # 面板常驻(推荐); ops/start-all.sh 为前台备选
EOF
