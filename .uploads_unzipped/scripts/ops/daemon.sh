#!/usr/bin/env bash
# daemon.sh — 无 systemd 时的轻量守护(nohup + pidfile + 重启循环 + 日志按日轮转)。
#
# 用法:
#   daemon.sh start   <name> <cmd...>   # 守护启动(<cmd...> 含解释器与参数, 如 python3 graphd/app.py)
#   daemon.sh stop    <name>            # 优雅停(supervisor 收 SIGTERM → 子进程 SIGTERM, 5s 后 SIGKILL)
#   daemon.sh status  <name>            # 存活/子进程 pid/当日日志路径
#   daemon.sh restart <name> <cmd...>   # stop(若在跑)后 start
#
# 形态(4.5):
#   - pidfile: ${D2D_DATA_DIR:-$HOME/.d2d-data}/run/<name>.pid(守护进程 pid)
#     + 同目录 <name>.child(当前子进程 pid, 每次拉起重写)
#   - 日志: ${D2D_DATA_DIR:-$HOME/.d2d-data}/logs/<name>-YYYY-MM-DD.log, 按日切分
#     (每次拉起按当日日期选文件; 跨午夜长跑的子进程留在原日文件, 下次拉起才换新文件)
#   - 重启循环: 子进程退出即按退避重启(1s 起翻倍, 30s 封顶; 单次存活 ≥10s 即复位 1s)
#   - 守护自身 nohup 脱离终端; start 前若 pidfile 对应进程存活即拒绝(防双实例);
#     本脚本不启动/重启任何现存服务, 只管自己拉起的 <name>。
#   - 路径一律经 $HOME / $D2D_DATA_DIR 推导, 绝不写用户家目录绝对路径字面量。
#   - 环境依赖带 seam: D2D_DATA_DIR 可 env 注入, 缺省回落 $HOME/.d2d-data。
#
# 主流程守卫(bash 等价 import.meta.url 守卫): 被 source 时只定义函数不执行主流程。
# 静态验证: bash -n scripts/ops/daemon.sh; shellcheck(如有); source 后无输出动作。
# 功能验收(归后续批, 本批只交付脚本 + 静态验证):
#   daemon.sh start dummy sleep 600; kill -9 <child>; sleep 3; daemon.sh status dummy
#   应见 child pid 已换新; 次日日志文件 <name>-<次日>.log 在下次拉起后出现; 收尾 daemon.sh stop dummy。

set -uo pipefail

DATA_DIR="${D2D_DATA_DIR:-$HOME/.d2d-data}"
RUN_DIR="$DATA_DIR/run"
LOG_DIR="$DATA_DIR/logs"
SCRIPT_PATH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

_pidfile() { printf '%s/%s.pid' "$RUN_DIR" "$1"; }
_childfile() { printf '%s/%s.child' "$RUN_DIR" "$1"; }
_logfile() { printf '%s/%s-%s.log' "$LOG_DIR" "$1" "$(date +%F)"; }

_valid_name() { [[ "$1" =~ ^[A-Za-z0-9._-]+$ ]]; }

# pidfile 对应进程是否存活(死 pidfile 视为不在跑)
_alive() {
    local pf; pf="$(_pidfile "$1")"
    [ -f "$pf" ] || return 1
    local pid; pid="$(cat "$pf" 2>/dev/null || true)"
    [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

# 内部子命令: 守护循环(由 start 经 nohup 拉起, 不直接对外用)
_supervise() {
    local name="$1"; shift
    local backoff=1
    local stop_requested=0
    echo "$$" > "$(_pidfile "$name")"
    trap 'stop_requested=1' TERM INT
    while [ "$stop_requested" -eq 0 ]; do
        local log; log="$(_logfile "$name")"
        local started; started="$(date +%s)"
        # 子进程输出追加进当日日志; 守护自身日志同文件(行首带 [daemon] 区分)
        echo "[daemon] $(date -u +%FT%TZ) start: $*" >>"$log"
        "$@" >>"$log" 2>&1 &
        local child=$!
        echo "$child" > "$(_childfile "$name")"
        # 等子进程退出, 期间可被 TERM/INT 打断(trap 置位后 wait 返回继续循环顶判断)
        wait "$child" 2>/dev/null
        local rc=$?
        rm -f "$(_childfile "$name")"
        if [ "$stop_requested" -ne 0 ]; then
            echo "[daemon] $(date -u +%FT%TZ) stop requested (child rc=$rc)" >>"$log"
            break
        fi
        local lived; lived=$(( $(date +%s) - started ))
        if [ "$lived" -ge 10 ]; then backoff=1; fi
        echo "[daemon] $(date -u +%FT%TZ) child exited rc=$rc after ${lived}s, restart in ${backoff}s" >>"$log"
        sleep "$backoff" &
        local sleeper=$!
        wait "$sleeper" 2>/dev/null
        if [ "$stop_requested" -ne 0 ]; then break; fi
        backoff=$(( backoff * 2 ))
        [ "$backoff" -gt 30 ] && backoff=30
    done
    # 收尾: 子进程若仍存活先 SIGTERM, 5s 后 SIGKILL; 清 pidfile
    local child; child="$(cat "$(_childfile "$name")" 2>/dev/null || true)"
    if [ -n "$child" ] && kill -0 "$child" 2>/dev/null; then
        kill -TERM "$child" 2>/dev/null || true
        for _ in 1 2 3 4 5 6 7 8 9 10; do
            kill -0 "$child" 2>/dev/null || break
            sleep 0.5
        done
        kill -KILL "$child" 2>/dev/null || true
    fi
    rm -f "$(_pidfile "$name")" "$(_childfile "$name")"
    exit 0
}

cmd_start() {
    local name="$1"; shift
    _valid_name "$name" || { echo "✗ 非法服务名: $name (仅 [A-Za-z0-9._-])" >&2; return 2; }
    [ "$#" -gt 0 ] || { echo "✗ start 需给启动命令: daemon.sh start <name> <cmd...>" >&2; return 2; }
    if _alive "$name"; then
        echo "✗ $name 已在跑(pid $(cat "$(_pidfile "$name")")) — 拒绝双实例(先 stop 再 start)" >&2
        return 1
    fi
    mkdir -p "$RUN_DIR" "$LOG_DIR"
    rm -f "$(_pidfile "$name")" "$(_childfile "$name")"
    local log; log="$(_logfile "$name")"
    # nohup 脱离终端; 守护进程自身 pid 落 pidfile(父进程写, 守护启动后自校验同值)
    nohup "$SCRIPT_PATH" _supervise "$name" "$@" >>"$log" 2>&1 < /dev/null &
    local sup=$!
    echo "$sup" > "$(_pidfile "$name")"
    sleep 1
    if _alive "$name"; then
        echo "$name 已守护启动(supervisor pid $sup; 子进程见 $(_childfile "$name"); 日志 $log)"
    else
        echo "✗ $name 守护进程 1s 内退出 — 见日志 $log" >&2
        return 1
    fi
}

cmd_stop() {
    local name="$1"
    _valid_name "$name" || { echo "✗ 非法服务名: $name" >&2; return 2; }
    if ! _alive "$name"; then
        rm -f "$(_pidfile "$name")" "$(_childfile "$name")"
        echo "$name 不在跑(已清死 pidfile)"
        return 0
    fi
    local pid; pid="$(cat "$(_pidfile "$name")")"
    kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do
        _alive "$name" || { echo "$name 已停"; return 0; }
        sleep 0.5
    done
    kill -KILL "$pid" 2>/dev/null || true
    rm -f "$(_pidfile "$name")" "$(_childfile "$name")"
    echo "$name 已强制停(SIGKILL)"
}

cmd_status() {
    local name="$1"
    _valid_name "$name" || { echo "✗ 非法服务名: $name" >&2; return 2; }
    if _alive "$name"; then
        local child; child="$(cat "$(_childfile "$name")" 2>/dev/null || echo '?')"
        echo "$name 运行中 supervisor=$(cat "$(_pidfile "$name")") child=$child 日志=$(_logfile "$name")"
    else
        echo "$name 未运行"
        return 1
    fi
}

cmd_restart() {
    local name="$1"; shift
    cmd_stop "$name" || true
    cmd_start "$name" "$@"
}

usage() {
    echo "用法: daemon.sh start|stop|status|restart <name> [cmd...]"
    echo "  start <name> <cmd...>  守护启动( nohup + pidfile + 重启循环 + 日志按日轮转 )"
    echo "  stop <name>             优雅停(SIGTERM 子进程, 5s 后 SIGKILL)"
    echo "  status <name>           存活/子进程 pid/当日日志路径"
    echo "  restart <name> <cmd...> stop 后 start"
    echo "数据根: \$D2D_DATA_DIR(缺省 \$HOME/.d2d-data); pidfile=<根>/run/<name>.pid; 日志=<根>/logs/<name>-YYYY-MM-DD.log"
}

main() {
    local cmd="${1:-}"
    case "$cmd" in
        _supervise) shift; _supervise "$@" ;;
        start) shift; [ "$#" -ge 2 ] || { usage >&2; return 2; }; cmd_start "$@" ;;
        stop) shift; [ "$#" -eq 1 ] || { usage >&2; return 2; }; cmd_stop "$@" ;;
        status) shift; [ "$#" -eq 1 ] || { usage >&2; return 2; }; cmd_status "$@" ;;
        restart) shift; [ "$#" -ge 2 ] || { usage >&2; return 2; }; cmd_restart "$@" ;;
        *) usage >&2; return 2 ;;
    esac
}

# 主流程守卫: 被 source 时只定义函数, 不执行 main(等价 import.meta.url 守卫)。
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    main "$@"
fi
