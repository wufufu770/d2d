# gd/handlers_admin.py — 4.1 管理面拆分(/reload/denylist + /write/transition-log + /reset, 逐字搬移自 app.py)
# 调用形态 handle_xxx(self, req, d) / handle_xxx(self, d) — self=app.Handler, d=依赖命名空间(app.py _GD_DEPS 装配)。
# 依赖注入规避双模块实例陷阱(queries_read.py 头注先例)。gates/schema/queries 纯函数
# 双分支导入(graphd.* / gd.* 两形态)。slowloris/信号量/认证本体仍在 app.Handler ——
# 本文件只含路由分支本体, 入口与行为零改动。
import uuid

try:
    from graphd.gd.gates import DENYLIST, _read_denylist_file
except Exception:
    from gd.gates import DENYLIST, _read_denylist_file


def handle_reload_denylist(self, d):
    if not self._auth("host"):
        return self._send(401, {"ok": False, "error": "unauthorized: host token required"})
    try:
        _dl_new = _read_denylist_file()
    except Exception as e:
        return self._send(500, {"ok": False, "error": f"denylist reload failed (keep old): {str(e)[:120]}"})
    with d._locked():
        DENYLIST["domains"] = _dl_new["domains"]
        DENYLIST["cidr_prefix"] = _dl_new["cidr_prefix"]
    return self._send(200, {"ok": True, "denylist": dict(DENYLIST),
                            "count": len(DENYLIST["domains"]) + len(DENYLIST["cidr_prefix"])})


def handle_transition_log(self, req, d):
    if not self._auth("host"):
        return self._send(403, {"ok": False, "error": "transition-log requires host token"})
    _tl_node = str(req.get("node_id") or "").strip()
    _tl_from = str(req.get("from_status") or "").strip()
    _tl_to = str(req.get("to_status") or "").strip()
    _tl_actor = str(req.get("actor") or "").strip()
    _tl_reason = str(req.get("reason") or "").strip()
    if not _tl_node:
        return self._send(400, {"ok": False, "error": "node_id required"})
    if not _tl_from or not _tl_to:
        return self._send(400, {"ok": False, "error": "from_status and to_status required"})
    if not _tl_actor:
        return self._send(400, {"ok": False, "error": "actor required"})
    if not _tl_reason:
        return self._send(400, {"ok": False, "error": "reason required"})
    _tl_id = str(uuid.uuid4())
    _tl_ok = False
    if d._transition_log_fn is not None:
        _tl_ok = bool(d._transition_log_fn({
            "transition_id": _tl_id, "node_id": _tl_node,
            "from_status": _tl_from, "to_status": _tl_to,
            "actor": _tl_actor, "reason": _tl_reason,
            "source_batch": str(req.get("source_batch") or "")}))
    if not _tl_ok:
        return self._send(500, {"ok": False, "error": "transition-log write failed (degraded)"})
    return self._send(200, {"ok": True, "transition_id": _tl_id})


def handle_reset(self, d):
    # V-12: /reset 改认 HOST token(原仅认遗留 P2P_TOKEN, 与主鉴权体系脱节)
    if not self._auth("host"):
        return self._send(403, {"ok": False, "error": "/reset requires host token"})
    # H18: close DB → 删目录(失败上报, 不再 ignore_errors 假成功) → 重新 init schema
    _out = d.reset_database()
    if not _out.get("ok"):
        return self._send(500, {"ok": False, "error": _out.get("error", "reset failed")})
    return self._send(200, {"ok": True})
