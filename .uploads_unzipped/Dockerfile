# d2d 全栈镜像(E39 推送纪律: docker 源规格)——graphd(LadybugDB)+网关+面板依赖就绪
#   构建期跑 install.sh（profile/skill/wordlist 步骤全在其中；另含 dsh 全局安装、
#   插件 npm ci、面板 client 构建与 ops/start-all.sh 生成），入口为 ops/start-all.sh
#   （经 scripts/ops/docker-entrypoint.sh 作 PID 1 守候，见下）。
#   未选 supervisord：启动逻辑已有 start-all.sh 唯一事实源（优雅停机、graphd
#   preflight 复用/接管、端口回落、CDP 条件启动）；再写 supervisord.conf 会复制
#   同一套启动命令成第二事实源，随 start-all.sh 漂移。entrypoint 薄 wrapper 只补
#   容器缺的三件事：前台守候、SIGTERM 优雅停机、/data 配置播种与 host-token 生成。
#   构建: docker build -t ghcr.io/wufufu770/d2d:<tag> .
#   运行: docker run -p 8766:8766 -p 8899:8899 -p 18888:18888 -p 8890:8890 -v d2d-data:/data ghcr.io/wufufu770/d2d:<tag>
#   注意：
#   - 构建要求 manifest.sha256 已随 HEAD 更新（install.sh 1.3 fail-closed：校验失败
#     即退出构建；构建上下文 .dockerignore 排除 .git，故构建期失败文案为通用口径，
#     无法区分“清单过期/文件被改”，以宿主机 git 检出里的分类为准）。
#   - 构建期 bake 的 host-token 已删（与安装同 RUN 层 rm，不入镜像层）；运行时未传
#     P2P_HOST_TOKEN 且未挂载 token 文件时，entrypoint 现场生成一个随机 token。
#   - cdp-proxy 缺省关闭（D2D_CDP=0）：slim 镜像无 chrome；要开需另装 chromium
#     并 -e D2D_CDP=1，此时为 5 进程，否则为 4 进程（graphd/egress/oast/dsh web）。
# node 版本：根 package.json engines 要求 node >=22.5；CI 主轨用 24
# （ci.yml/gates.yml/release.yml 均为 node 24，dsh-compat 22 仅为最低支持轨），
# 故与 CI 主轨对齐用 node:24-bookworm-slim（原 node:22 已低于 CI 主轨）。
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-pip curl unzip zstd bash procps git && \
    rm -rf /var/lib/apt/lists/*
# procps：start-all.sh 的 stop_graceful 用 pkill/pgrep；git：install.sh 校验失败时
# 分类“清单过期/文件被改”需 git（构建上下文无 .git 时仍报通用文案，见头注释）。
WORKDIR /d2d
COPY . .
RUN pip install --break-system-packages --no-cache-dir -r requirements.txt && \
    npm ci --no-audit --no-fund --omit=dev
# 构建期跑 install.sh：装配 dsh profiles(web/headless)+pentest skill+字典资产校验
# 并生成 ops/start-all.sh（入口）。其中 dsh 全局安装与插件 npm ci 也由 install.sh
# 做，不再于此重复。DSH_HOME/D2D_DATA_DIR 指到镜像内非卷路径：/data 是 VOLUME，
# 构建期写进卷路径的内容不会进镜像，故模板配置先落 /root/.d2d-data，运行时由
# entrypoint 按需播种进 /data。
ENV DSH_HOME=/root/.dsh \
    D2D_DATA_DIR=/root/.d2d-data
RUN bash install.sh /d2d && rm -f /root/.config/d2d/host-token
# 上行 rm 与安装同 RUN 层：install.sh 写入的随机 host-token 不进任何镜像层，
# 防同一镜像起出的多容器共享同一 host token（3.4 同族问题）。
ENV D2D_DATA_DIR=/data \
    D2D_CDP=0 \
    P2P_GRAPHD=http://127.0.0.1:8766 \
    P2P_PROXY_PORT=18888
RUN mkdir -p /data
VOLUME /data
EXPOSE 8766 8899 18888 8890
# 入口：ops/start-all.sh（全栈：graphd+egress+oast+dsh web；cdp-proxy 缺省关见头注释）。
# start-all.sh 本身后台拉起后即返回，不能直接作 PID 1（容器会立即退出），故经
# scripts/ops/docker-entrypoint.sh 守候（source 启动脚本使各服务成为其子进程，
# 前台 wait 任一退出即结束，SIGTERM 时优雅停机）。
ENTRYPOINT ["bash", "scripts/ops/docker-entrypoint.sh"]
