# gd/handlers_structured.py — 4.1 结构化写面拆分(/write/finding + /write/signal + /write/hypothesis + /write/endpoint, 逐字搬移自 app.py)
# 调用形态 handle_structured_writes(self, req, d) — self=app.Handler, d=依赖命名空间(app.py _GD_DEPS 装配)。
# 依赖注入规避双模块实例陷阱(queries_read.py 头注先例)。gates/schema/queries 纯函数
# 双分支导入(graphd.* / gd.* 两形态)。slowloris/信号量/认证本体仍在 app.Handler ——
# 本文件只含路由分支本体, 入口与行为零改动。
import json
import os
import re
import time
from datetime import datetime, timezone

try:
    from graphd.gd.gates import (CONFIG_ADVICE_RE, JUNK_PATTERNS, _URL_RE, auth_tier_gate,
                                 candidate_watermark_reject, config_reject, content_hash,
                                 cvss_or_default, dedup_cat, endpoint_sig_duplicate,
                                 evidence_ref, normalize_title, redact_pii, repairability_classify,
                                 repro_gate, source_hash, title_tokens, titles_duplicate, url_sig)
    from graphd.gd.queries import FINDING_DEDUP_SCAN_SQL
    from graphd.gd.schema import pick_write_eng, write_scope_auth
except Exception:
    from gd.gates import (CONFIG_ADVICE_RE, JUNK_PATTERNS, _URL_RE, auth_tier_gate,
                          candidate_watermark_reject, config_reject, content_hash,
                          cvss_or_default, dedup_cat, endpoint_sig_duplicate,
                          evidence_ref, normalize_title, redact_pii, repairability_classify,
                          repro_gate, source_hash, title_tokens, titles_duplicate, url_sig)
    from gd.queries import FINDING_DEDUP_SCAN_SQL
    from gd.schema import pick_write_eng, write_scope_auth


def handle_structured_writes(self, req, d):
    # P0-3 取消令牌的 worker 侧通道: 全局暂停文件存在 → 写通道 409, 在跑 worker 下一次
    # 写图即知停机并自行收尾(实证 0905: 僵尸派发器靠进程猎杀停不干净)。brief 已 instruct。
    if d._d2d_paused():
        return self._send(409, {"ok": False, "error": "d2d-paused — 全局暂停中(stopAll/熔断), 任务立即收尾退出"})
    # V-12: 移除重复 _auth("worker")(上方 :152-154 已统一校验, 原 :157-160 为死代码)
    # 注意: req 已由 do_POST 开头解析, 此处严禁重复 rfile.read(#27 双读挂死)
    with d._locked():  # V-11: 锁带 5s deadline
        try:
            conn = d.kuzu.Connection(d.db())
            # W5: 写入归属 — 显式 eng > 唯一 active > 载荷 host 对 active scope 投票 > ''。
            # 多开并行时 worker JSON 带 "eng" 字段即精准归属; per-eng 暂停在此生效(停 A 不误伤 B)。
            _ar = conn.execute("MATCH (e:Engagement) WHERE e.status = 'active' RETURN e.name, e.scope")
            _actives = []
            while _ar.has_next():
                _row = _ar.get_next()
                _actives.append({"name": str(_row[0] or ""), "scope": str(_row[1] or "") if len(_row) > 1 else ""})
            _hosts = []
            for _fld in ("endpoint_url", "url", "repro", "title"):
                for _m in _URL_RE.finditer(str(req.get(_fld) or "")):
                    try:
                        from urllib.parse import urlparse as _up
                        _h = _up(_m.group(0)).hostname
                        if _h and _h not in ("127.0.0.1", "localhost"):
                            _hosts.append(str(_h).lower())
                    except Exception:
                        pass
            _eng = pick_write_eng(str(req.get("eng") or ""), _actives, _hosts)
            # E40-B4(#104): 暂停核验升级 owner/epoch — 失租自停写的旧暂停文件
            # 不再阻塞新持有者(接管后 leased_by≠暂停文件 by → STALE 放行)
            if _eng:
                _pause_why = d._eng_pause_block_reason(_eng, conn, hint="任务立即收尾退出")
                if _pause_why:
                    return self._send(409, {"ok": False, "error": _pause_why})
            # E40-B1(#101): 归属与正向范围授权解耦 — 归属命中后载荷 host 逐一对【被归属
            # engagement 的 scope】做 host/domain/IP/CIDR 授权(write_scope_auth 纯函数):
            # 修掉"恰一个 active 时范围外目标借有效归属入图"的授权错配洞;
            # 无归属(eng='')仍按 0913 H13 fail-closed 403 保留。
            _ok_sc, _why_sc = write_scope_auth(_eng, _hosts, _actives)
            if not _ok_sc:
                return self._send(403, {"ok": False, "error": _why_sc})
            if self.path == "/write/finding":
                title = str(req.get("title") or "").strip()
                if not title:
                    return self._send(400, {"ok": False, "error": "title required"})
                # F8: severity 枚举校验
                sev = str(req.get("severity") or "medium").lower()
                if sev not in ("critical", "high", "medium", "low", "info"):
                    return self._send(400, {"ok": False, "error": f"invalid severity: {sev}"})
                pii_hits = 0
                for fld in ("title", "repro", "evidence_dir"):
                    if req.get(fld):
                        req[fld], k = redact_pii(str(req[fld])); pii_hits += k
                tl = title.lower().strip()
                if tl in ("test", "t", "x"):
                    return self._send(400, {"ok": False, "error": "placeholder finding rejected"})
                if any(j in tl for j in JUNK_PATTERNS):
                    return self._send(400, {"ok": False, "error": "garbage-listed finding rejected"})
                # 垃圾拒收出口: config/info 级加固建议直接 400(worker 改写 signal 或升级证据), 不再降级入库
                _crej, _crej_reason = config_reject(sev, str(req.get("category") or ""), title)
                if _crej:
                    return self._send(400, {"ok": False, "error": _crej_reason})
                # issue #89 前置: 类别名归一(写入即 canonical, 防命名漂移逃逸去重);
                # 缺省/空 category 归一默认类(dedup_cat, 与去重读侧同口径 — 否则缺省写入
                # 与显式 'vuln' 存量互不命中, 同标题去重被空类绕过)
                cat = dedup_cat(req.get("category"))
                # R3: 配置建议归类 —— medium+ 的加固项仍降级 config-advice 入库供人工复核
                if cat in ("config", "config-advice", "hardening") or \
                        (sev in ("low", "info") and CONFIG_ADVICE_RE.search(tl)):
                    cat = "config-advice"
                # #6: repro 强制门(纯函数 repro_gate) — worker 收到 400 后可当场自纠重写
                _ok_rp, _err_rp = repro_gate(sev, req.get("repro"))
                if not _ok_rp:
                    return self._send(400, {"ok": False, "error": _err_rp})
                # 0917 C3: 鉴权档位门 — 结构化 JSON 路径与 host Cypher 路径(finding_gates)同规:
                # high/critical 必须注明档位(原门只挂在 cypher 路径, worker 推荐路径=死代码)。
                # 审计修正: 检查对象是结构化参数 title+repro, 不是 cypher 字符串。
                _ok_tier, _err_tier = auth_tier_gate(sev, title, str(req.get("repro") or ""))
                if not _ok_tier:
                    return self._send(400, {"ok": False, "error": _err_tier})
                # candidate 积压水位门 — 积压超阈值时 low/medium/info 暂收(429), high/critical 不受限
                _wm = int(os.environ.get("P2P_CANDIDATE_WATERMARK", "100"))
                if _wm > 0:
                    _bk = conn.execute("MATCH (f:Finding {gate_status:'candidate'}) WHERE f.eng = $e RETURN count(f)",
                                       parameters={"e": _eng})
                    _backlog = int(list(_bk.get_next())[0]) if _bk.has_next() else 0
                    _wm_rej, _wm_reason = candidate_watermark_reject(sev, _backlog, _wm)
                    if _wm_rej:
                        return self._send(429, {"ok": False, "error": _wm_reason})
                # #11: 去重门 — 同 category 下 normalized(title) 重复(纯函数 titles_duplicate)即拒,
                # 返回已有 finding id(worker 补证据而非重复新建)。实证: 同标题 finding ×2~3,
                # 每条重复 candidate 白耗一个完整验证 worker 回合, 漏斗计数被灌水。
                # 签名去重(与 triage.mjs 同口径): 同 host+path+category 高相似 → 409;
                # 跨 host 同 path+category 高相似 → 放行但标 related_to(三网关同缺陷归并)。
                _norm = normalize_title(title)
                _fhost, _fpath = url_sig(title, str(req.get("repro") or ""))
                _ftoks = title_tokens(title)
                _rt = ""
                if _norm or _fpath:
                    # 缺省/空 category 去重域归一(读侧): 存量 ''/NULL 行(旧缺省写入)一并
                    # 纳入候选(SQL 单点在 queries.FINDING_DEDUP_SCAN_SQL), 应用侧按
                    # dedup_cat 归一比对 — 缺省写入与显式 'vuln' 互查命中; 显式跨类仍隔离。
                    _r = conn.execute(FINDING_DEDUP_SCAN_SQL, parameters={"c": cat, "e": _eng})
                    while _r.has_next():
                        _row = _r.get_next()
                        _eid, _etitle, _erepro = str(_row[0]), str(_row[1] or ""), str(_row[2] or "")
                        _ecat = str(_row[3] or "") if len(_row) > 3 else ""
                        if dedup_cat(_ecat) != cat:
                            continue  # 归一后不同域 → 不互查(显式其他 category 仍隔离)
                        if _norm and titles_duplicate(_norm, normalize_title(_etitle)):
                            return self._send(409, {"ok": False, "existing_id": _eid,
                                                    "error": f"duplicate finding: 与 {_eid}('{_etitle[:60]}') 标题重复(category={cat}) — 请勿新建重复条目; 补充证据用 /write/signal 引用该 finding id"})
                        _ehost, _epath = url_sig(_etitle, _erepro)
                        _rel = endpoint_sig_duplicate(_fhost, _fpath, _ftoks, _ehost, _epath, title_tokens(_etitle))
                        if _rel == "dup":
                            return self._send(409, {"ok": False, "existing_id": _eid,
                                                    "error": f"duplicate finding(端点签名): 与 {_eid}('{_etitle[:60]}') 同 host+path+category 高相似 — 补充证据用 /write/signal 引用该 finding id"})
                        if _rel == "related" and not _rt:
                            _rt = _eid
                # 3C: 双哈希 + 证据指针接线(CREATE 前; 列值一律取「脱敏后落库终值」)。
                # content_hash 部件顺序(拍板约定): (title, repro, evidence_dir) — 与下方
                # CREATE 绑定的 $title/$repro/$edir 参数表达式逐字同源(此处 title/repro/
                # evidence_dir 均已过 :上方 redact_pii 门)。
                # source_hash: 本端点无独立 URL 入参字段 — 现场 URL 载体是 title+repro 内嵌
                # URL(url_sig 同源), 取首个非本地(≠127.0.0.1/localhost)http(s) URL 做
                # 规范化指纹; 无 URL → ''(拍板: 确无 URL 字段写空)。
                # evidence_ref: 3B helper(eng + finding id), 本批次不落盘; eng=''(兜底归属)
                # 或被穿越防护拒收时自然为 ''。任一计算异常 → 列写 '', 不阻塞写入。
                _fid = str(req.get("id") or f"f-{int(time.time()*1000)}")
                _ch = _sh = _eref = ""
                try:
                    _ch = content_hash(title, str(req.get("repro") or ""),
                                       str(req.get("evidence_dir") or ""))
                    for _m in _URL_RE.finditer(f"{title} {str(req.get('repro') or '')}"):
                        try:
                            from urllib.parse import urlparse as _up3c
                            _h3c = _up3c(_m.group(0)).hostname
                        except Exception:
                            continue
                        if _h3c and _h3c not in ("127.0.0.1", "localhost"):
                            _sh = source_hash(_m.group(0))
                            break
                    _eref = evidence_ref(_eng, _fid)
                except Exception:
                    pass  # 哈希/路径失败不阻塞写入(列落 '' = schema DEFAULT 同语义)
                # E46-2: repairability 回填(4-4B 段2 写入接线) — 纯函数按 category/title/repro
                # 三分类(cfg_one_click|code_change|arch_change)。只落 cls 列(加列=三处同步+
                # 版本 bump 另批); why 由读侧 JS 镜像 domain/repairability.mjs 同源词表重算。
                _repair_cls, _repair_why = repairability_classify(cat, title, str(req.get("repro") or ""))
                conn.execute(
                    "CREATE (f:Finding {id:$id, title:$title, severity:$sev, cvss:$cvss, "
                    "evidence_dir:$edir, repro:$repro, category:$cat, gate_status:'candidate', ts:$ts, related_to:$rt, eng:$eng, "
                    "content_hash:$ch, source_hash:$sh, evidence_ref:$eref, repairability:$rep})",
                    parameters={"id": _fid,
                                "title": title, "sev": sev,
                                "cvss": cvss_or_default(req.get("cvss")),
                                "edir": str(req.get("evidence_dir") or ""),
                                "repro": str(req.get("repro") or ""),
                                "cat": cat,
                                "rt": _rt,
                                "eng": _eng,
                                "ts": str(req.get("ts") or datetime.now(timezone.utc).isoformat()),
                                "ch": _ch, "sh": _sh, "eref": _eref,
                                "rep": _repair_cls})
            elif self.path == "/write/signal":
                # I-014: Signal.evidence 脱敏
                _ev_raw = str(req.get("evidence") or "")[:2000]
                _ev_raw, _ = redact_pii(_ev_raw)
                _sid = str(req.get("id") or f"s-{int(time.time()*1000)}")
                _ep = str(req.get("endpoint_url") or "").strip()
                # 3C: 双哈希 + 证据指针接线(CREATE 前)。
                # content_hash 部件顺序(拍板约定): (evidence,) — 必须取 :上方截 2000 +
                # redact_pii 之后、CREATE 之前的最终值(先例 :I-014)。
                # source_hash: 本端点 URL 字段 = endpoint_url 入参; 仅当与 :下方内联
                # Endpoint upsert 同款接受(http(s) 前缀且 ≤500)才取指纹 — source_hash
                # 恒与「实际建了 Endpoint 的那个来源」对应; 缺失/非 http(s)/超长 → ''。
                # evidence_ref: 3B helper(eng + signal id), 本批次不落盘; eng=''(兜底)或
                # 被穿越防护拒收时自然为 ''。任一计算异常 → 列写 '', 不阻塞写入。
                _ch = _sh = _eref = ""
                try:
                    _ch = content_hash(_ev_raw)
                    if _ep and re.match(r"^https?://", _ep, re.I) and len(_ep) <= 500:
                        _sh = source_hash(_ep)
                    _eref = evidence_ref(_eng, _sid)
                except Exception:
                    pass  # 哈希/路径失败不阻塞写入(列落 '' = schema DEFAULT 同语义)
                # 0913 星图层: surface/boundary 坐标枚举(软校验, 枚举外置空 — 覆盖图只认
                # 枚举坐标, 自由文本会碎象限; 具体描述留在 evidence)
                _surface = str(req.get("surface") or "").strip().lower()
                if _surface not in ("request", "response", "js", "business", "flow", "apk", "mini"):
                    _surface = ""
                _boundary = str(req.get("boundary") or "").strip().lower()
                if _boundary not in ("outer", "inner", "cross"):
                    _boundary = ""
                # T1-4-2: gate_anchor 门禁结构化锚(可选字段, schema 权威定义
                # docs/gate-anchor-schema.md)。校验语义(拍板三条, 见文档 §3):
                # ①空/缺 → 列落 ''(DEFAULT 同语义, 存量写入零变化);
                # ②非空 → 须为 ≤8192 字符的合法 JSON object 且顶层含 gate_d1/gate_v 键之一,
                #   任一不满足即 400(fail 防规避: 锚是调度器确定性消费的数据, 残缺锚比无锚
                #   更危险 — 刻意不做 surface/boundary 式"枚举外置空"软降级); 长度钳在
                #   parse 之前(防超大 JSON 拖慢解析)。错误码沿现有惯例 {"ok":false,"error":…}。
                # ③合法 → 原文透传入库(参数绑定 $ga, 服务端不派生不改写; denylist 红线
                #   扫描已在上游对整包 req 生效, 锚内容无豁免); /query 读侧零改动(列随行返回)。
                _ga = str(req.get("gate_anchor") or "").strip()
                if _ga:
                    if len(_ga) > 8192:
                        return self._send(400, {"ok": False, "error": "gate_anchor too long (must be <= 8192 chars)"})
                    try:
                        _ga_obj = json.loads(_ga)
                    except Exception as e:
                        return self._send(400, {"ok": False, "error": f"invalid gate_anchor (must be JSON): {str(e)[:80]}"})
                    if not isinstance(_ga_obj, dict) or not ("gate_d1" in _ga_obj or "gate_v" in _ga_obj):
                        return self._send(400, {"ok": False, "error": "gate_anchor must be a JSON object with a gate_d1 or gate_v key"})
                conn.execute(
                    "CREATE (s:Signal_ {id:$id, type:$t, weight:$w, status:$st, evidence:$ev, ts:$ts, ring:$ring, eng:$eng, surface:$su, boundary:$bo, "
                    "gate_anchor:$ga, "
                    "content_hash:$ch, source_hash:$sh, evidence_ref:$eref})",
                    parameters={"id": _sid,
                                "t": str(req.get("type") or "unknown"),
                                "w": float(req.get("weight") or 1.0),
                                "st": str(req.get("status") or "open"),
                                "ev": _ev_raw,
                                "ts": str(req.get("ts") or datetime.now(timezone.utc).isoformat()),
                                "ring": str(req.get("ring") or "discovery"),
                                "eng": _eng,
                                "su": _surface,
                                "bo": _boundary,
                                "ga": _ga,
                                "ch": _ch, "sh": _sh, "eref": _eref})
                # #5: 内联 endpoint_url — graphd 代写 Endpoint 节点(缺则建) + AT 边,
                # N2 规则(Signal-[:AT]->Endpoint)由此闭环(worker /query 只读无法自建边)。
                if _ep and re.match(r"^https?://", _ep, re.I) and len(_ep) <= 500:
                    d.upsert_endpoint(conn, _ep,
                                    str(req.get("endpoint_tech") or ""),
                                    str(req.get("endpoint_chain") or ""), eng=_eng)
                    conn.execute(
                        "MATCH (s:Signal_ {id:$sid}), (e:Endpoint {url:$u}) CREATE (s)-[:AT]->(e)",
                        parameters={"sid": _sid, "u": _ep})
            elif self.path == "/write/endpoint":
                # #5: worker 可写的 Endpoint 通道(独立于 signal 内联) — upsert 幂等
                url = str(req.get("url") or "").strip()
                if not url or len(url) > 500:
                    return self._send(400, {"ok": False, "error": "url required (1-500 chars)"})
                if not re.match(r"^https?://", url, re.I):
                    return self._send(400, {"ok": False, "error": "url must start with http(s)://"})
                _tech, _ = redact_pii(str(req.get("tech") or "")[:100])
                # L0/L1 分级验证: authorized 标记仅 host token 可置 — worker 不可自授权
                # (worker 自标 = L1 硬门形同虚设); 未带 authorized 字段的常规 upsert 不受影响。
                _want_az = str(req.get("authorized") or "").strip().lower() in ("1", "true", "yes", "on")
                if _want_az and not self._auth("host"):
                    return self._send(403, {"ok": False, "error": "authorized=true requires host token — 授权资产标记归宿主管, worker 不可自授权(L1 硬门)"})
                eid = d.upsert_endpoint(conn, url, _tech,
                                      str(req.get("business_chain") or ""),
                                      str(req.get("param") or ""),
                                      str(req.get("method") or "GET"), eng=_eng,
                                      authorized=_want_az)
                return self._send(200, {"ok": True, "id": eid, "authorized": bool(_want_az)})
            else:
                # 0913 星图层: 假设生命周期(action=claim|resolve) — 同款语义:
                # claim=CAS 认领(409 保护 + 15min 租约回收), resolve=裁决落定
                # (confirmed 必须带证据引用, 无证据强制降级 suspected; refuted 一等公民)。
                _hact = str(req.get("action") or "").strip().lower()
                _hid = str(req.get("id") or "").strip()
                if _hact == "claim":
                    if not _hid:
                        return self._send(400, {"ok": False, "error": "claim requires hypothesis id"})
                    # 0916 修复(误导性 409): 原实现把「id 不存在」与「已被他人认领」都回 409
                    # 已被他人认领 —— 排查被带偏(实证: 探针用不存在的 id 也得到「已被他人
                    # 认领且租约未过期」)。先判存在与终态, 再走 CAS。
                    _ex = conn.execute("MATCH (h:Hypothesis {id:$id}) RETURN h.status AS st",
                                       parameters={"id": _hid})
                    if not _ex.has_next():
                        return self._send(404, {"ok": False, "error": f"hypothesis {_hid} 不存在"})
                    _st_now = str(_ex.get_next()[0] or "")
                    if _st_now not in ("open", "claimed"):
                        return self._send(409, {"ok": False,
                                                "error": f"hypothesis {_hid} 已是终态 {_st_now} — 无需认领(需重验请新建假设)"})
                    _stale = int(time.time() * 1000) - 15 * 60 * 1000
                    # 0917 H6: eng 过滤同 resolve — 共享黑板跨项目隔离
                    _creng = str(req.get("eng") or "").strip()
                    _cr = conn.execute(
                        "MATCH (h:Hypothesis {id:$id}) WHERE ($eng = '' OR h.eng = $eng) AND (h.status='open' OR (h.status='claimed' AND h.claimed_at < $stale)) "
                        "SET h.status='claimed', h.claimed_by=$w, h.claimed_at=$at RETURN h.id AS id",
                        parameters={"id": _hid, "w": _eng + ":" + str(req.get("worker") or "host"),
                                    "at": int(time.time() * 1000), "stale": _stale, "eng": _creng})
                    if not _cr.has_next():
                        return self._send(409, {"ok": False,
                                                "error": f"hypothesis {_hid} 已被他人认领且租约未过期(15min) — 勿重复认领"})
                    return self._send(200, {"ok": True, "claimed": str(_cr.get_next()[0])})
                if _hact == "resolve":
                    if not _hid:
                        return self._send(400, {"ok": False, "error": "resolve requires hypothesis id"})
                    _verdict = str(req.get("verdict") or "").strip().lower()
                    if _verdict not in ("confirmed", "refuted", "suspected"):
                        return self._send(400, {"ok": False, "error": "verdict must be confirmed|refuted|suspected"})
                    _evref = str(req.get("evidence_ref") or "").strip()[:200]
                    # 证据门: confirmed 必须带证据引用(Finding/Signal_ id 或请求响应摘要);
                    # 无证据的 confirmed 被系统强制降级 suspected(同款降级)。
                    _downgraded = False
                    if _verdict == "confirmed" and not _evref:
                        _verdict, _downgraded = "suspected", True
                    # 0917 H6: eng 过滤 — 请求带 eng 时仅裁决本 engagement 的假设
                    # (共享黑板跨项目 h-id 隔离; 未带 eng 的旧调用方维持原语义)
                    _reng = str(req.get("eng") or "").strip()
                    _rr = conn.execute(
                        "MATCH (h:Hypothesis {id:$id}) WHERE ($eng = '' OR h.eng = $eng) "
                        "SET h.status=$v, h.verdict=$v, h.evidence_ref=$ev, h.claimed_by='' "
                        "RETURN h.id AS id",
                        parameters={"id": _hid, "v": _verdict, "ev": _evref, "eng": _reng})
                    if not _rr.has_next():
                        return self._send(404, {"ok": False, "error": f"hypothesis {_hid} 不存在或归属其他 engagement"})
                    return self._send(200, {"ok": True, "resolved": _hid, "verdict": _verdict,
                                            "downgraded": _downgraded})
                # I-014: Hypothesis.text 脱敏
                _txt_raw = str(req.get("text") or "")[:1500]
                _txt_raw, _ = redact_pii(_txt_raw)
                conn.execute(
                    "CREATE (h:Hypothesis {id:$id, text:$txt, strategy:$strat, status:'open', ts:$ts, eng:$eng})",
                    parameters={"id": str(req.get("id") or f"h-{int(time.time()*1000)}"),
                                "txt": _txt_raw,
                                "strat": str(req.get("strategy") or "inversion"),
                                "eng": _eng,
                                "ts": str(req.get("ts") or datetime.now(timezone.utc).isoformat())})
        except TimeoutError as _te:
            return self._send(503, {"ok": False, "error": f"graph busy (V-11 lock deadline): {_te}"})
        except Exception as e:
            return self._send(500, {"ok": False, "error": str(e)[:200]})
    return self._send(200, {"ok": True})
