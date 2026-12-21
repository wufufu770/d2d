# gd/handlers_health.py — 4.1 GET 面拆分(/health + /authorized, 逐字搬移自 app.py)
# 调用形态 handle_xxx(self, d) — self=app.Handler, d=依赖命名空间(app.py _GD_DEPS 装配)。
# 依赖注入规避双模块实例陷阱(queries_read.py 头注先例)。gates/schema/queries 纯函数
# 双分支导入(graphd.* / gd.* 两形态)。slowloris/信号量/认证本体仍在 app.Handler ——
# 本文件只含路由分支本体, 入口与行为零改动。
import os

try:
    from graphd.gd.gates import hostport_of
except Exception:
    from gd.gates import hostport_of


def handle_health(self, d):
    # V-12: 不回显 DB_PATH(本机信息暴露面收敛)
    # M8 守护自愈: version/pid/started_at — start-all 预检做"只杀自己人"三重校验
    # (pidfile + /proc starttime + 版本握手, 任一不符视为外来者不接管)
    # 8-2: 审计可用性显式化 —— 仅降级时追加 audit_degraded 字段(schema_degraded 同款
    # 条件键形态): {"import": 导入级原因, "write_failures": 累计写失败, "first_error":
    # 首错摘要}。健康时不新增字段(健康面零噪音); _audit_degraded_status 纯读零副作用,
    # 回显绝不影响本响应与任何业务路径。
    _audit_deg = d._audit_degraded_status()
    self._send(200, {"ok": True, "version": d.VERSION, "pid": os.getpid(), "started_at": d.STARTED_AT, **({"schema_degraded": list(d.SCHEMA_DEGRADED)} if d.SCHEMA_DEGRADED else {}), **({"audit_degraded": _audit_deg} if _audit_deg else {})})


def handle_authorized(self, d):
    # L0/L1 分级验证: 授权资产集合查询 — L1 主动验证硬门的数据出口。
    # 与 /query 同级认证(worker/host token); validator.js 亦可经 q() 直查同表
    # (MATCH (e:Endpoint) WHERE e.authorized = true), 两口同源不双写。
    if not self._auth("worker"):
        return self._send(401, {"ok": False, "error": "unauthorized: X-Auth (worker/host) token required"})
    with d._locked():  # V-11: 锁带 5s deadline
        try:
            conn = d.kuzu.Connection(d.db())
            r = conn.execute("MATCH (e:Endpoint) WHERE e.authorized = true RETURN e.url")
            items = []
            while r.has_next():
                u = str(r.get_next()[0] or "")
                items.append({"url": u, "hostport": hostport_of(u)})
        except TimeoutError as _te:
            return self._send(503, {"ok": False, "error": f"graph busy (V-11 lock deadline): {_te}"})
        except Exception as e:
            return self._send(500, {"ok": False, "error": str(e)[:200]})
    return self._send(200, {"ok": True, "authorized": items, "count": len(items)})
