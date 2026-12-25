# -*- coding: utf-8 -*-
"""onestop_defect.py — 一站式研发平台缺陷适配器（公司层·缺陷模板与提单接入规范 §二/§五）

事实来源：2026-12-22/23/24 实测的 luban.dev.ztoeco.com `/qc/issue/*` 与 `/qc/comment/*` 接口
（复用本机已登录 Chrome 的 CDP 会话，不保存任何账密）。

用法（帮助用 `python onestop_defect.py <cmd> -h`）：
  selftest                                          纯本地自检（不连浏览器）
  profile get --version-date 20261229 --menu 配送价格
  profile set --key "20261229|配送价格" --file profile.json --confirmed-by 用户
  profile list
  title --input defect_input.json
  precheck --tcs "TC-IMP-39,TC-IMP-52" --keywords "重量模板,错误明细" [--out hits.json]
  detail --code ISS... [--out detail.json]
  query --codes "ISS...,ISS..." [--out snapshot.json] [--diff prev.json] [--with-comments]
  create --input defect_input.json [--execute] [--out-dir evidence_dir]
  comment --code ISS... --content "..." [--execute]
  append-desc --code ISS... --file append.html [--execute]   # 追加验证结论/证据到描述（/qc/issue/edit，已实证；自动加下划线分隔行+追加时间）
  start-fix --code ISS... [--execute]
  deliver --code ISS... --fix-version-code VER... --fix-version-name "..." [--content "..."] [--execute]
  close --code ISS... --fix-version-code VER... --fix-version-name "..." --content "..." [--execute]
  return --code ISS... --content "..." [--reason ISSUE_NOFIXED] [--execute]

写操作（append-desc/comment/start-fix/deliver/close/return/create）默认 dry-run 只打印将发送的内容，
加 `--execute` 才真正调用平台接口；技能侧必须在用户拍板后才加 `--execute`。
`reopen` 平台接口尚未实证，不猜接口：请走平台界面重开后再用 detail 回读。

环境变量覆盖（测试用）：ONESTEP_DEFECT_TITLEMAP / ONESTEP_DEFECT_PROFILES / ONESTEP_DEFECT_PORT
"""
from __future__ import annotations

import argparse
import datetime as _dt
import html
import json
import os
import sys
import tempfile
import time
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = Path(__file__).resolve().parent          # 公司包/adapters
COMPANY_DIR = HERE.parent                       # 公司包
PACK = COMPANY_DIR.parent                       # agentqa_test

SEVERITIES = ("P0", "P1", "P2", "P3")
PRIORITIES = ("HIGH", "MIDDLE", "LOW")

# 描述固定骨架（顺序即落单顺序）：key -> 段名
SECTION_ORDER = [
    ("problem", "问题"),
    ("cases", "用例与预期"),
    ("steps", "复现步骤（含造数）"),
    ("actual", "实际结果"),
    ("rule_basis", "规则依据"),
    ("judgment", "判定过程（四闸门+D1~D6）"),
    ("impact", "影响面"),
    ("regression", "修复回归要求"),
    ("evidence", "证据"),
    ("notes", "备注"),
]
REQUIRED_SECTIONS = ("problem", "cases", "steps", "actual", "rule_basis", "judgment", "regression")

PROFILE_REQUIRED = (
    "version_date", "biz_line", "menu",
    "develop_user", "develop_user_id", "handle_user", "handle_user_id",
    "test_user", "test_user_id",
    "product_code", "product_name", "find_version_code", "find_version_name",
    "find_env", "find_stage", "application_type", "type", "root_cause",
    "test_method", "repetition_rate", "severity_priority_map",
)


def _now() -> str:
    return _dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _load_json(path) -> dict:
    p = Path(path)
    if not p.is_file():
        raise SystemExit(f"✗ 文件不存在：{p}")
    return json.loads(p.read_text(encoding="utf-8-sig"))


def _write_json(path, obj) -> None:
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- 配置 / 映射 / 配置档
def _company_config() -> dict:
    env = os.environ.get("AGENT_COMPANY_CONFIG")
    cands = [Path(env)] if env else []
    cands += [COMPANY_DIR / "agent-company.json", Path.cwd() / "公司包" / "agent-company.json"]
    for p in cands:
        if p.is_file():
            return json.loads(p.read_text(encoding="utf-8-sig"))
    raise SystemExit("✗ 未定位到 agent-company.json（公司包缺失→按技能契约记 BLOCKED）")


def _expand(path_str: str, cfg: dict) -> Path:
    s = str(path_str)
    for k, v in (cfg.get("paths") or {}).items():
        s = s.replace("{paths.%s}" % k, str(v))
    return Path(s)


def _platform_cfg(cfg: dict | None = None) -> dict:
    cfg = cfg or _company_config()
    return ((cfg.get("integrations") or {}).get("defect_platform") or {})


def title_map_path() -> Path:
    env = os.environ.get("ONESTEP_DEFECT_TITLEMAP")
    if env:
        return Path(env)
    cfg = _company_config()
    dp = _platform_cfg(cfg)
    if dp.get("title_map"):
        return _expand(dp["title_map"], cfg)
    return COMPANY_DIR / "defect_title_map.json"


def profiles_path() -> Path:
    env = os.environ.get("ONESTEP_DEFECT_PROFILES")
    if env:
        return Path(env)
    cfg = _company_config()
    dp = _platform_cfg(cfg)
    if dp.get("profiles"):
        return _expand(dp["profiles"], cfg)
    return COMPANY_DIR / "defect_profiles.json"


def port() -> int:
    env = os.environ.get("ONESTEP_DEFECT_PORT")
    if env:
        return int(env)
    dp = _platform_cfg()
    if not dp.get("cdp_port"):
        raise SystemExit("✗ integrations.defect_platform.cdp_port 未配置（或设 ONESTEP_DEFECT_PORT）")
    return int(dp["cdp_port"])


def base_url() -> str:
    dp = _platform_cfg()
    return str(dp.get("base_url") or "https://luban.dev.ztoeco.com").rstrip("/")


def _ensure_enabled() -> None:
    if not _platform_cfg().get("enabled"):
        raise SystemExit("✗ integrations.defect_platform.enabled=false，未接入缺陷平台")


def load_title_map(path=None) -> dict:
    p = Path(path) if path else title_map_path()
    return _load_json(p)


def load_profiles(path=None) -> dict:
    p = Path(path) if path else profiles_path()
    if not p.is_file():
        return {"schema": 1, "updated": _now(), "profiles": {}}
    d = json.loads(p.read_text(encoding="utf-8-sig"))
    if "profiles" not in d or not isinstance(d["profiles"], dict):
        d["profiles"] = {}
    return d


def save_profiles(data: dict, path=None) -> None:
    p = Path(path) if path else profiles_path()
    data["updated"] = _now()
    _write_json(p, data)


def make_key(version_date: str, menu: str) -> str:
    return f"{version_date}|{menu}"


def _resolve_version_date(version_date: str | None, batch: str | None, tmap: dict) -> str:
    if version_date:
        vd = str(version_date).strip()
        if not (len(vd) == 8 and vd.isdigit()):
            raise SystemExit(f"✗ --version-date 须为 8 位发布日（如 20261229）；迭代批次请改用 --batch")
        return vd
    if batch:
        rd = (tmap.get("releaseDates") or {})
        if batch in rd:
            return str(rd[batch])
        raise SystemExit(f"✗ 版本批次 {batch!r} 不在标题映射表 releaseDates（已知：{sorted(rd)}）→ 请确认版本日")
    raise SystemExit("✗ 缺少 --version-date 或 --batch")


def _resolve_biz_line(biz: str | None, tmap: dict) -> str:
    if not biz:
        return ""
    return str((tmap.get("bizLines") or {}).get(biz, biz))


def _resolve_menu(menu: str, tmap: dict) -> str:
    return str((tmap.get("menus") or {}).get(menu, menu))


def _normalize_profile_key(raw: str, tmap: dict) -> str:
    s = str(raw or "").strip()
    if "|" not in s:
        raise SystemExit(f"✗ profile key 格式应为 <8位版本日>|<菜单>，实际 {raw!r}")
    vpart, mpart = [x.strip() for x in s.split("|", 1)]
    if not (len(vpart) == 8 and vpart.isdigit()):
        rd = tmap.get("releaseDates") or {}
        if vpart in rd:
            vpart = str(rd[vpart])
        else:
            raise SystemExit(f"✗ profile key 版本日非法：{vpart!r}（须 8 位日期或 releaseDates 批次，如 12.24）")
    menu_tag = _resolve_menu(mpart, tmap)
    if not menu_tag:
        raise SystemExit("✗ profile key 缺少菜单")
    return make_key(vpart, menu_tag)


def compose_title(version_date: str, biz_line: str, menu: str, tcs, severity: str, phenomenon: str) -> str:
    if isinstance(tcs, str):
        tcs = [x.strip() for x in tcs.replace("，", ",").split(",") if x.strip()]
    tcs = [str(x).strip() for x in (tcs or []) if str(x).strip()]
    if not version_date or not biz_line or not menu:
        raise ValueError("标题槽位不完整：缺少版本日/业务线/菜单")
    if not tcs:
        raise ValueError("标题缺少 TC 编号")
    if severity not in SEVERITIES:
        raise ValueError(f"严重度必须是 {SEVERITIES} 之一，实际 {severity!r}")
    phenomenon = " ".join(str(phenomenon or "").split()).strip().rstrip("。")
    if not phenomenon:
        raise ValueError("标题缺少现象一句话")
    return f"【{version_date}】【{biz_line}】【{menu}】{'/'.join(tcs)}（{severity}）{phenomenon}"


def render_description(sections: dict) -> str:
    missing = [k for k in REQUIRED_SECTIONS if not (sections or {}).get(k)]
    if missing:
        raise ValueError("描述缺少必填段：" + "、".join(dict(SECTION_ORDER).get(k, k) for k in missing))
    out = ["<ul>"]
    for key, label in SECTION_ORDER:
        val = (sections or {}).get(key)
        if val in (None, "", [], ()):
            continue
        items = val if isinstance(val, list) else [val]
        for item in items:
            out.append(f"<li><strong>{label}</strong>：{html.escape(str(item))}</li>")
    out.append("</ul>")
    return "\n".join(out)


def _suggested_profile(version_date: str, biz_line: str, menu_tag: str, tmap: dict, extra: dict | None = None) -> dict:
    extra = dict(extra or {})
    defaults = dict(tmap.get("platformDefaults") or {})
    p = {
        "version_date": version_date,
        "biz_line": biz_line,
        "menu": menu_tag,
        "develop_user": "",
        "develop_user_id": None,
        "handle_user": "",
        "handle_user_id": None,
        "test_user": "",
        "test_user_id": None,
        "severity_priority_map": dict(tmap.get("severityToPriority") or {}),
    }
    p.update(defaults)
    for k, v in extra.items():
        if v is not None and k in PROFILE_REQUIRED:
            p[k] = v
    # 常用别名：handle 默认跟随 develop
    if not p.get("handle_user") and p.get("develop_user"):
        p["handle_user"] = p["develop_user"]
    if not p.get("handle_user_id") and p.get("develop_user_id"):
        p["handle_user_id"] = p["develop_user_id"]
    if extra.get("handle_user") is not None:
        p["handle_user"] = extra["handle_user"]
    if extra.get("handle_user_id") is not None:
        p["handle_user_id"] = extra["handle_user_id"]
    # 槽位以推导值为准，extra 不得覆盖版本日/菜单（业务线未传时保留 extra 值）
    p["version_date"] = version_date
    if biz_line:
        p["biz_line"] = biz_line
    p["menu"] = menu_tag
    return p


def _validate_profile(profile: dict) -> None:
    miss = [k for k in PROFILE_REQUIRED if profile.get(k) in (None, "", [], {})]
    if miss:
        raise SystemExit("✗ 配置档缺少字段：" + ", ".join(miss))
    bad = [p for p in (profile.get("severity_priority_map") or {}).values() if p not in PRIORITIES]
    if bad:
        raise SystemExit(f"✗ severity_priority_map 值非法：{bad}")


# ---------------------------------------------------------------- 平台客户端（CDP 复用已登录 Chrome）
class OneStopClient:
    def __init__(self, base: str | None = None, cdp_port: int | None = None, timeout_ms: int = 25000):
        self.base = (base or base_url()).rstrip("/")
        self.cdp_port = int(cdp_port or port())
        self.timeout_ms = timeout_ms
        self._pw = None
        self._browser = None
        self._ctx = None

    def _connect(self):
        if self._ctx is not None:
            return
        try:
            from playwright.sync_api import sync_playwright
        except Exception as e:  # noqa: BLE001
            raise SystemExit(f"✗ Python playwright 不可用：{e}")
        self._pw = sync_playwright().start()
        try:
            self._browser = self._pw.chromium.connect_over_cdp(f"http://127.0.0.1:{self.cdp_port}", timeout=20000)
        except Exception as e:  # noqa: BLE001
            self.close()
            raise SystemExit(f"✗ 连接 Chrome CDP 127.0.0.1:{self.cdp_port} 失败（需已登录一站式平台的浏览器实例）：{e}")
        ctxs = self._browser.contexts
        if not ctxs:
            self.close()
            raise SystemExit("✗ CDP 浏览器没有可用 context")
        self._ctx = ctxs[0]

    def post(self, path: str, payload: dict, timeout_ms: int | None = None) -> dict:
        self._connect()
        url = self.base + path
        data = json.dumps(payload, ensure_ascii=False)
        resp = self._ctx.request.post(
            url, data=data, headers={"Content-Type": "application/json", "Accept": "application/json"},
            timeout=timeout_ms or self.timeout_ms,
        )
        text = resp.text()
        try:
            body = json.loads(text)
        except Exception:  # noqa: BLE001
            raise RuntimeError(f"POST {path} HTTP {resp.status} 非 JSON：{text[:400]}")
        if not isinstance(body, dict) or not body.get("success"):
            msg = body.get("message") if isinstance(body, dict) else text[:300]
            raise RuntimeError(f"POST {path} 失败（HTTP {resp.status}）：{msg}")
        return body

    def close(self):
        try:
            if self._browser is not None:
                self._browser.close()
        except Exception:  # noqa: BLE001
            pass
        try:
            if self._pw is not None:
                self._pw.stop()
        except Exception:  # noqa: BLE001
            pass
        self._browser = None
        self._ctx = None
        self._pw = None

    # --- 平台接口封装 ---
    def detail(self, code: str) -> dict:
        return self.post("/qc/issue/detail", {"code": code}, 20000).get("data") or {}

    def page(self, term: str, size: int = 50) -> list:
        cfg = _company_config()
        dp = _platform_cfg(cfg)
        product = dp.get("product_code") or (load_title_map().get("platformDefaults") or {}).get("product_code") or "PRO2307058000"
        body = self.post("/qc/issue/page", {"codeOrTitle": term, "page": 1, "size": size,
                                           "relatedProductList": product}, 20000)
        data = body.get("data")
        if isinstance(data, list):
            return data
        if isinstance(data, dict):
            return data.get("records") or data.get("list") or []
        return []

    def comments(self, code: str, size: int = 50) -> list:
        body = self.post("/qc/comment/list", {"businessCode": code, "page": 1, "size": size}, 20000)
        data = body.get("data")
        if isinstance(data, list):
            return data
        if isinstance(data, dict):
            return data.get("records") or data.get("list") or []
        return []


def _summary(d: dict) -> dict:
    return {
        "code": d.get("code"),
        "title": d.get("title"),
        "status": d.get("status"),
        "statusDesc": d.get("statusDesc"),
        "priority": d.get("priority"),
        "priorityDesc": d.get("priorityDesc"),
        "developUserName": d.get("developUserName"),
        "handleUserName": d.get("handleUserName"),
        "fixVersionCode": d.get("fixVersionCode"),
        "fixVersionName": d.get("fixVersionName"),
        "deliverTime": d.get("deliverTime"),
        "closeTime": d.get("closeTime"),
        "updateTime": d.get("updateTime"),
        "operableEvents": [e.get("code") for e in (d.get("operableEvents") or []) if isinstance(e, dict)],
    }


# ---------------------------------------------------------------- 命令实现
def cmd_title(args):
    tmap = load_title_map()
    if args.input:
        data = _load_json(args.input)
        vd = _resolve_version_date(data.get("version_date"), data.get("version_batch"), tmap)
        biz = _resolve_biz_line(data.get("biz_line"), tmap)
        if not data.get("menu"):
            raise SystemExit("✗ input 缺少 menu")
        menu = _resolve_menu(data["menu"], tmap)
        print(compose_title(vd, biz, menu, data.get("tcs") or data.get("tc"), data.get("severity"), data.get("phenomenon")))
        return 0
    vd = _resolve_version_date(args.version_date, args.batch, tmap)
    biz = _resolve_biz_line(args.biz_line, tmap)
    menu = _resolve_menu(args.menu, tmap)
    print(compose_title(vd, biz, menu, args.tcs or args.tc, args.severity, args.phenomenon))
    return 0


def cmd_profile(args):
    tmap = load_title_map()
    if args.profile_cmd == "list":
        d = load_profiles()
        rows = [{"key": k, **{x: v.get(x) for x in ("version_date", "biz_line", "menu", "develop_user", "confirmed_by", "confirmed_at", "first_defect_code")}}
                for k, v in sorted(d.get("profiles", {}).items())]
        print(json.dumps({"profiles_path": str(profiles_path()), "count": len(rows), "items": rows}, ensure_ascii=False, indent=1))
        return 0
    if args.profile_cmd == "set":
        profile = _load_json(args.file)
        _validate_profile(profile)
        key = _normalize_profile_key(args.key, tmap) if args.key else make_key(
            str(profile["version_date"]), _resolve_menu(str(profile["menu"]), tmap))
        d = load_profiles()
        rec = dict(profile)
        rec["confirmed_by"] = args.confirmed_by or "用户"
        rec["confirmed_at"] = _now()
        d.setdefault("profiles", {})[key] = rec
        save_profiles(d)
        print(json.dumps({"status": "SAVED", "key": key, "profiles_path": str(profiles_path()), "profile": rec}, ensure_ascii=False, indent=1))
        return 0
    # get
    if args.input:
        inp = _load_json(args.input)
        vd = _resolve_version_date(args.version_date or inp.get("version_date"), args.batch or inp.get("version_batch"), tmap)
        biz = _resolve_biz_line(args.biz_line or inp.get("biz_line"), tmap)
        menu = args.menu or inp.get("menu")
        if not menu:
            raise SystemExit("✗ profile get 需要 --menu（或 input JSON 的 menu）")
        menu_tag = _resolve_menu(menu, tmap)
        extra = {k: inp.get(k) for k in PROFILE_REQUIRED if k in inp and k not in ("version_date", "biz_line", "menu")}
        extra.update(inp.get("overrides") or {})
        tc = args.tc or inp.get("tc") or inp.get("tcs")
        sev = args.severity or inp.get("severity")
        phen = args.phenomenon or inp.get("phenomenon")
    else:
        vd = _resolve_version_date(args.version_date, args.batch, tmap)
        biz = _resolve_biz_line(args.biz_line, tmap)
        if not args.menu:
            raise SystemExit("✗ profile get 需要 --menu")
        menu_tag = _resolve_menu(args.menu, tmap)
        extra = {}
        tc = args.tc
        sev = args.severity
        phen = args.phenomenon
    if args.extra_json:
        extra.update(json.loads(args.extra_json))
    key = make_key(vd, menu_tag)
    profiles = load_profiles().get("profiles", {})
    if key in profiles:
        prof = profiles[key]
        out = {"found": True, "key": key, "profile": prof}
        if biz and prof.get("biz_line") and prof["biz_line"] != biz:
            out["warning"] = f"业务线冲突：传入 {biz}，已确认档为 {prof['biz_line']}→请人工确认"
        print(json.dumps(out, ensure_ascii=False, indent=1))
        return 0
    suggested = _suggested_profile(vd, biz, menu_tag, tmap, extra)
    out = {"found": False, "status": "NEED_CONFIRM", "key": key, "suggested": suggested,
           "note": "首次该版本+菜单新增缺陷：请将 suggested 呈报用户确认/修改；确认后 profile set 写档，后续同键复用"}
    if tc and sev and phen:
        try:
            out["title_preview"] = compose_title(vd, suggested.get("biz_line") or "<业务线>", menu_tag, tc, sev, phen)
        except Exception as e:  # noqa: BLE001
            out["title_preview_error"] = str(e)
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 0


def cmd_precheck(args):
    tcs = [x.strip() for x in (args.tcs or args.tc or "").replace("，", ",").split(",") if x.strip()]
    kws = [x.strip() for x in (args.keywords or "").replace("，", ",").split(",") if x.strip()]
    terms = tcs + kws
    if not terms:
        raise SystemExit("✗ precheck 至少需要 --tcs 或 --keywords 之一")
    _ensure_enabled()
    client = OneStopClient(cdp_port=args.port)
    hits = {}
    try:
        for term in terms:
            arr = client.page(term)
            for x in arr:
                code = x.get("code")
                if not code:
                    continue
                rec = hits.setdefault(code, {
                    "code": code, "title": x.get("title"), "status": x.get("status"),
                    "statusDesc": x.get("statusDesc"), "priorityDesc": x.get("priorityDesc"),
                    "developUserName": x.get("developUserName"), "matched_by": [],
                })
                if term not in rec["matched_by"]:
                    rec["matched_by"].append(term)
    finally:
        client.close()
    items = sorted(hits.values(), key=lambda r: (r.get("status") == "CLOSED", r.get("code") or ""))
    open_hits = [r for r in items if r.get("status") != "CLOSED"]
    decision = "HIT_OPEN" if open_hits else ("HIT_CLOSED" if items else "CLEAR")
    out = {"fetched_at": _now(), "terms": terms, "decision": decision, "hits": items}
    if args.out:
        _write_json(args.out, out)
    print(json.dumps(out, ensure_ascii=False, indent=1))
    if args.fail_on_open_hit and open_hits:
        return 2
    return 0


def cmd_detail(args):
    _ensure_enabled()
    client = OneStopClient(cdp_port=args.port)
    try:
        d = client.detail(args.code)
    finally:
        client.close()
    out = {"fetched_at": _now(), "code": args.code, "summary": _summary(d), "data": d}
    if args.out:
        _write_json(args.out, {"fetched_at": _now(), "data": d})
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 0


def _iter_codes(s: str):
    return [x.strip() for x in (s or "").replace("，", ",").split(",") if x.strip()]


def cmd_query(args):
    codes = _iter_codes(args.codes)
    if args.file:
        codes += _iter_codes(Path(args.file).read_text(encoding="utf-8-sig").replace("\n", ","))
    codes = list(dict.fromkeys(codes))
    if not codes:
        raise SystemExit("✗ query 需要 --codes 或 --file")
    _ensure_enabled()
    client = OneStopClient(cdp_port=args.port)
    items = []
    try:
        for code in codes:
            try:
                d = client.detail(code)
                s = _summary(d)
                if args.with_comments:
                    cs = client.comments(code)
                    s["commentCount"] = len(cs)
                    s["latestComment"] = (cs[-1].get("content") if cs else "")
                items.append(s)
            except Exception as e:  # noqa: BLE001
                items.append({"code": code, "error": str(e)})
    finally:
        client.close()
    out = {"fetched_at": _now(), "items": items}
    if args.diff:
        prev = _load_json(args.diff)
        prev_items = prev.get("items") or prev.get("data") or []
        prev_map = {x.get("code"): x for x in prev_items if isinstance(x, dict) and x.get("code")}
        changes = []
        keys = ("status", "statusDesc", "fixVersionName", "closeTime", "deliverTime", "updateTime", "commentCount")
        for it in items:
            old = prev_map.get(it.get("code"))
            if not old:
                changes.append({"code": it.get("code"), "change": "NEW_IN_SNAPSHOT"})
                continue
            ch = {k: {"from": old.get(k), "to": it.get(k)} for k in keys
                  if k in it and (k != "commentCount" or "commentCount" in old) and old.get(k) != it.get(k)}
            if ch:
                changes.append({"code": it.get("code"), "changes": ch})
        out["diff_from"] = str(args.diff)
        out["changes"] = changes
    if args.out:
        _write_json(args.out, {k: out[k] for k in ("fetched_at", "items")})
        out["snapshot_written"] = str(args.out)
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 0


def _resolve_profile_for_create(data: dict, tmap: dict):
    vd = _resolve_version_date(data.get("version_date"), data.get("version_batch"), tmap)
    biz = _resolve_biz_line(data.get("biz_line"), tmap)
    if not data.get("menu"):
        raise SystemExit("✗ 缺少 menu")
    menu_tag = _resolve_menu(data["menu"], tmap)
    key = data.get("profile_key") or make_key(vd, menu_tag)
    prof = load_profiles().get("profiles", {}).get(key)
    if not prof:
        suggested = _suggested_profile(vd, biz, menu_tag, tmap, data.get("overrides") or {})
        out = {"status": "NEED_CONFIRM", "key": key, "suggested": suggested,
               "note": "首次该版本+菜单建单：必须先由用户确认并 profile set 写档；未确认不调用创建接口"}
        if data.get("tc") or data.get("tcs"):
            try:
                out["title_preview"] = compose_title(vd, suggested.get("biz_line") or biz or "<业务线>", menu_tag,
                                                     data.get("tc") or data.get("tcs"), data.get("severity"), data.get("phenomenon"))
            except Exception:  # noqa: BLE001
                pass
        print(json.dumps(out, ensure_ascii=False, indent=1))
        raise SystemExit(3)
    if biz and prof.get("biz_line") and prof["biz_line"] != biz:
        raise SystemExit(f"✗ 业务线冲突：输入 {biz}，配置档 {key} 为 {prof['biz_line']}；请先确认配置档")
    return key, prof, vd, menu_tag


def _build_add_payload(profile: dict, data: dict, title: str, desc: str) -> dict:
    ov = data.get("overrides") or {}
    sev = data.get("severity")
    if sev not in SEVERITIES:
        raise SystemExit(f"✗ severity 须为 {SEVERITIES} 之一，实际 {sev!r}")
    prio = ov.get("priority") or (profile.get("severity_priority_map") or {}).get(sev)
    if prio not in PRIORITIES:
        raise SystemExit(f"✗ 优先级映射失败：severity={sev} → {prio!r}（须 HIGH/MIDDLE/LOW）")

    payload = {
        "title": title,
        "description": desc,
        "findEnv": ov.get("find_env") or profile.get("find_env"),
        "findStage": ov.get("find_stage") or profile.get("find_stage"),
        "priority": prio,
        "applicationType": ov.get("application_type") or profile.get("application_type"),
        "repetitionRate": ov.get("repetition_rate") or (profile.get("repetition_rate") if not data.get("partial_repro") else "OCCASIONAL"),
        "rootCause": ov.get("root_cause") or profile.get("root_cause"),
        "testMethod": ov.get("test_method") or profile.get("test_method"),
        "type": ov.get("type") or profile.get("type"),
        "productCode": profile.get("product_code"),
        "productName": profile.get("product_name"),
        "findVersionCode": profile.get("find_version_code"),
        "findVersionName": profile.get("find_version_name"),
        "findUserId": "",
        "findUserName": "",
        "ccUserList": [],
        "developUserId": ov.get("develop_user_id", profile.get("develop_user_id")),
        "developUserName": ov.get("develop_user", profile.get("develop_user")),
        "handleUserId": ov.get("handle_user_id", profile.get("handle_user_id")),
        "handleUserName": ov.get("handle_user", profile.get("handle_user")),
        "testUserId": ov.get("test_user_id", profile.get("test_user_id")),
        "testUserName": ov.get("test_user", profile.get("test_user")),
        "tags": ov.get("tags") or [],
        "attachments": ov.get("attachments") or [],
        "testcaseCodes": ov.get("testcaseCodes") or [],
        "sprintCode": "",
        "sprintName": "",
    }
    return payload


def _pick_created_issue(arr, title: str, tc: str, pre_codes) -> dict | None:
    pre = set(pre_codes or ())
    cands = [
        x for x in (arr or [])
        if isinstance(x, dict) and x.get("code") and x.get("code") not in pre
        and ((x.get("title") or "") == title or tc in (x.get("title") or ""))
    ]
    if not cands:
        return None

    def _ts(x):
        return str(x.get("updateTime") or x.get("updatedTime") or x.get("createTime") or "")

    cands.sort(key=lambda x: ((x.get("title") or "") == title, _ts(x)), reverse=True)
    return cands[0]


def cmd_create(args):
    tmap = load_title_map()
    data = _load_json(args.input)
    key, prof, vd, menu_tag = _resolve_profile_for_create(data, tmap)
    tcs = data.get("tcs") or data.get("tc")
    if isinstance(tcs, str):
        tcs = [x.strip() for x in tcs.replace("，", ",").split(",") if x.strip()]
    if not tcs:
        raise SystemExit("✗ 缺少 tc/tcs")
    phenomenon = data.get("phenomenon")
    title = compose_title(vd, prof["biz_line"], menu_tag, tcs, data.get("severity"), phenomenon)
    if data.get("sections"):
        desc = render_description(data["sections"])
    elif data.get("description_html"):
        desc = data["description_html"]
        missing = [label for k, label in SECTION_ORDER if k in REQUIRED_SECTIONS and label.split("（")[0] not in desc]
        if missing:
            raise SystemExit("✗ description_html 缺少必填段标记：" + "、".join(missing) + "（建议改用 sections 结构化字段）")
    else:
        raise SystemExit("✗ 缺少 sections（建议）或 description_html")
    payload = _build_add_payload(prof, data, title, desc)
    out = {"status": "DRY_RUN", "key": key, "title": title, "payload": payload}
    if not args.execute:
        print(json.dumps(out, ensure_ascii=False, indent=1))
        return 0
    _ensure_enabled()
    client = OneStopClient(cdp_port=args.port)
    try:
        pre_codes = set()
        try:
            pre_codes = {x.get("code") for x in client.page(str(tcs[0]))
                         if isinstance(x, dict) and x.get("code")}
        except Exception:
            pre_codes = set()
        resp = client.post("/qc/issue/add", payload, 30000)
        code = None
        if isinstance(resp.get("data"), dict):
            code = resp["data"].get("code")
        found = None
        if not code:
            for attempt in range(6):
                time.sleep(1.5)
                found = _pick_created_issue(client.page(str(tcs[0])), title, str(tcs[0]), pre_codes)
                if found:
                    code = found.get("code")
                    break
        if not code:
            raise SystemExit("✗ 创建接口返回成功但未回查到单号（请到平台核对是否重复/延迟）")
        time.sleep(1.5)
        d = client.detail(code)
        if args.out_dir:
            _write_json(Path(args.out_dir) / f"{code}_detail.json", {"fetched_at": _now(), "data": d})
        profs = load_profiles()
        rec = profs.get("profiles", {}).get(key)
        if rec is not None:
            rec.setdefault("first_defect_code", code)
            rec.setdefault("first_defect_title", title)
            rec.setdefault("first_defect_created_at", _now())
            save_profiles(profs)
        print(json.dumps({"status": "CREATED", "code": code, "key": key, "title": title,
                          "summary": _summary(d), "detail_file": (str(Path(args.out_dir) / f"{code}_detail.json") if args.out_dir else None)},
                         ensure_ascii=False, indent=1))
        return 0
    finally:
        client.close()


def cmd_comment(args):
    payload = {"businessCode": args.code, "content": args.content}
    if not args.execute:
        print(json.dumps({"status": "DRY_RUN", "action": "comment", "payload": payload}, ensure_ascii=False, indent=1))
        return 0
    _ensure_enabled()
    client = OneStopClient(cdp_port=args.port)
    try:
        resp = client.post("/qc/comment/add", payload, 30000)
        time.sleep(1.0)
        cs = client.comments(args.code)
        print(json.dumps({"status": "EXECUTED", "action": "comment", "response": resp,
                          "commentCount": len(cs), "latestComment": (cs[-1].get("content") if cs else "")},
                         ensure_ascii=False, indent=1))
        return 0
    finally:
        client.close()


def _editable_payload(d: dict, new_desc: str) -> dict:
    out = {}
    for k in ("code", "id", "testUserId", "developUserId", "handleUserId", "tags"):
        if d.get(k) is not None:
            out[k] = d[k]
    for k in ("title", "requirementName", "applicationType", "findVersionName", "findVersionCode",
              "testUserName", "repetitionRate", "priority", "type", "findEnv", "fixVersionName",
              "fixVersionCode", "rootCause", "testMethod", "developUserName", "handleUserName",
              "findStage", "sprintName", "requirementCode", "productCode", "productName"):
        out[k] = d.get(k) if d.get(k) is not None else ""
    out["description"] = new_desc
    out["tags"] = d.get("tags") or []
    return out


APPEND_SEP = "<p>________________________________________</p>"


def render_append_block(content: str, at: str) -> str:
    """追加描述块：空行+单独一行下划线分隔+追加时间+正文（调用方传系统当前时间）。"""
    body = (content or "").strip()
    if not body:
        raise SystemExit("✗ append-desc --file 内容为空")
    return f"\n\n{APPEND_SEP}\n<p><strong>追加时间</strong>：{at}</p>\n{body}\n"


def cmd_append_desc(args):
    content = Path(args.file).read_text(encoding="utf-8-sig")
    body = content.strip()
    if not body:
        raise SystemExit("✗ append-desc --file 内容为空")
    now = _dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    block = render_append_block(body, now)
    if not args.execute:
        print(json.dumps({"status": "DRY_RUN", "action": "append-desc", "code": args.code,
                          "append_time": now, "path": "/qc/issue/edit", "block": block},
                         ensure_ascii=False, indent=1))
        return 0
    _ensure_enabled()
    client = OneStopClient(cdp_port=args.port)
    try:
        d0 = client.detail(args.code)
        desc0 = d0.get("description") or ""
        if d0.get("status") == "CLOSED":
            print(json.dumps({"status": "SKIPPED", "action": "append-desc", "reason": "issue_closed",
                              "code": args.code, "descLen": len(desc0)}, ensure_ascii=False, indent=1))
            return 0
        if body in desc0:
            print(json.dumps({"status": "SKIPPED", "action": "append-desc", "reason": "content_exists",
                              "code": args.code, "descLen": len(desc0)}, ensure_ascii=False, indent=1))
            return 0
        payload = _editable_payload(d0, desc0 + block)
        resp = client.post("/qc/issue/edit", payload, 30000)
        time.sleep(1.0)
        d1 = client.detail(args.code)
        desc1 = d1.get("description") or ""
        prefix_ok = desc1.startswith(desc0)
        once_ok = desc1.count(block) == 1
        changed = [k for k in ("title", "status", "statusDesc", "handleUserName", "fixVersionCode",
                               "fixVersionName", "deliverTime", "closeTime") if d0.get(k) != d1.get(k)]
        ok = prefix_ok and once_ok and not changed
        print(json.dumps({"status": "EXECUTED" if ok else "VERIFY_FAILED", "action": "append-desc",
                          "code": args.code, "append_time": now, "response": resp,
                          "descLenBefore": len(desc0), "descLenAfter": len(desc1),
                          "prefixPreserved": prefix_ok, "appendedOnce": once_ok,
                          "changedFields": changed}, ensure_ascii=False, indent=1))
        return 0 if ok else 1
    finally:
        client.close()


def _transition(args, action: str, path: str, payload: dict, expect: str | None):
    if not args.execute:
        print(json.dumps({"status": "DRY_RUN", "action": action, "path": path, "payload": payload}, ensure_ascii=False, indent=1))
        return 0
    _ensure_enabled()
    client = OneStopClient(cdp_port=args.port)
    try:
        d0 = client.detail(payload.get("code", args.code))
        before = _summary(d0)
        resp = client.post(path, payload, 25000)
        time.sleep(1.5)
        d1 = client.detail(d0.get("code") or args.code)
        after = _summary(d1)
        out = {"status": "EXECUTED", "action": action, "before": before, "after": after, "response": resp}
        if expect and after.get("status") != expect:
            out["warning"] = f"期望终态 {expect}，实际 {after.get('status')}（请检查平台校验）"
            print(json.dumps(out, ensure_ascii=False, indent=1))
            return 1
        print(json.dumps(out, ensure_ascii=False, indent=1))
        return 0
    finally:
        client.close()


def cmd_start_fix(args):
    return _transition(args, "start-fix", "/qc/issue/startFix", {"code": args.code}, "FIXING")


def cmd_deliver(args):
    payload = {"code": args.code, "fixVersionCode": args.fix_version_code, "fixVersion": args.fix_version_code,
               "fixVersionName": args.fix_version_name, "content": args.content or "交付测试验证"}
    return _transition(args, "deliver", "/qc/issue/deliveryValidated", payload, "TESTING")


def cmd_close(args):
    payload = {"code": args.code, "fixVersionCode": args.fix_version_code, "fixVersion": args.fix_version_code,
               "fixVersionName": args.fix_version_name, "content": args.content}
    return _transition(args, "close", "/qc/issue/validatedAccessClosed", payload, "CLOSED")


def cmd_return(args):
    payload = {"code": args.code, "reason": args.reason, "content": args.content}
    return _transition(args, "return", "/qc/issue/backToRepair", payload, "WAIT_FIX")


def cmd_reopen(args):
    raise SystemExit("✗ reopen 接口尚未实证，不猜接口：请在平台界面重开后用 detail/query 回读")


# ---------------------------------------------------------------- selftest
def selftest() -> int:
    fails = []
    stats = {"ok": 0}

    def ck(name, cond):
        if cond is not True:
            fails.append(name)
        else:
            stats["ok"] += 1

    title = compose_title("20261229", "冷链云仓", "配送价格", ["TC-IMP-39"], "P0", "测试现象。")
    ck("title_slots", title == "【20261229】【冷链云仓】【配送价格】TC-IMP-39（P0）测试现象")
    title_multi = compose_title("20261229", "冷链快运", "货量考核政策", "TC-QP3-04,TC-QP3-06", "P1", "多TC同根")
    ck("title_multi_tc", title_multi == "【20261229】【冷链快运】【货量考核政策】TC-QP3-04/TC-QP3-06（P1）多TC同根")
    try:
        compose_title("20261229", "冷链云仓", "配送价格", [], "P0", "x")
        fails.append("title_no_tc_should_fail")
    except ValueError:
        pass

    secs = {k: f"{k}-内容" for k in ("problem", "cases", "steps", "actual", "rule_basis", "judgment", "regression")}
    desc = render_description(secs)
    ck("desc_labels", all(lbl in desc for lbl in ("问题", "用例与预期", "复现步骤（含造数）", "实际结果",
                                                  "规则依据", "判定过程（四闸门+D1~D6）", "修复回归要求")))
    try:
        render_description({k: v for k, v in secs.items() if k != "judgment"})
        fails.append("desc_missing_required_should_fail")
    except ValueError:
        pass

    tmap = load_title_map()
    ck("map_release_1224", (tmap.get("releaseDates") or {}).get("12.24") == "20261229")
    ck("map_biz", (tmap.get("bizLines") or {}).get("云仓") == "冷链云仓")
    ck("map_priority", (tmap.get("severityToPriority") or {}).get("P0") == "HIGH")
    ck("make_key", make_key("20261229", "配送价格") == "20261229|配送价格")

    with tempfile.TemporaryDirectory() as td:
        tp = Path(td) / "profiles.json"
        prof = _suggested_profile("20261229", "冷链云仓", "配送价格", tmap, {
            "develop_user": "开发A", "develop_user_id": 1, "test_user": "测试B", "test_user_id": 2,
        })
        _validate_profile(prof)
        data = {"schema": 1, "profiles": {make_key("20261229", "配送价格"): prof}}
        save_profiles(data, tp)
        d2 = load_profiles(tp)
        ck("profile_roundtrip", make_key("20261229", "配送价格") in d2["profiles"])
        payload = _build_add_payload(prof, {"severity": "P0", "sections": secs}, title, desc)
        ck("payload_priority", payload["priority"] == "HIGH" and payload["productCode"] == "PRO2307058000")
        ck("payload_title", payload["title"].startswith("【20261229】【冷链云仓】【配送价格】TC-IMP-39（P0）"))

    desc_esc = render_description({**secs, "actual": "a<b & c"})
    ck("desc_html_escape", "a&lt;b &amp; c" in desc_esc and "<b" not in desc_esc)
    ck("key_normalize", _normalize_profile_key("12.24|配送价格", tmap) == make_key("20261229", "配送价格"))
    ck("pick_created",
       (_pick_created_issue([
           {"code": "OLD", "title": "T", "updateTime": "2026-12-24 10:00:00"},
           {"code": "NEW", "title": "T", "updateTime": "2026-12-24 11:00:00"},
       ], "T", "TC-1", {"OLD"}) or {}).get("code") == "NEW")

    if fails:
        print("SELFTEST FAILED:", "; ".join(fails))
        return 1
    print(f"selftest OK: {stats['ok']} checks (+2 negative) (title/description/map/profile/payload/escape/key/pick)")
    return 0


# ---------------------------------------------------------------- CLI
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="onestop_defect", description="一站式研发平台缺陷适配器（CDP 复用已登录会话）")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("selftest").set_defaults(func=lambda a: selftest())

    p_title = sub.add_parser("title", help="仅渲染标题（本地）")
    p_title.add_argument("--version-date"); p_title.add_argument("--batch")
    p_title.add_argument("--biz-line"); p_title.add_argument("--menu")
    p_title.add_argument("--tc"); p_title.add_argument("--tcs")
    p_title.add_argument("--severity"); p_title.add_argument("--phenomenon")
    p_title.add_argument("--input")
    p_title.set_defaults(func=cmd_title)

    p_prof = sub.add_parser("profile", help="配置档：版本日+菜单 首次确认/复用")
    psub = p_prof.add_subparsers(dest="profile_cmd", required=True)
    pg = psub.add_parser("get")
    pg.add_argument("--version-date"); pg.add_argument("--batch")
    pg.add_argument("--biz-line"); pg.add_argument("--menu")
    pg.add_argument("--input"); pg.add_argument("--extra-json")
    pg.add_argument("--tc"); pg.add_argument("--severity"); pg.add_argument("--phenomenon")
    pg.set_defaults(func=cmd_profile)
    ps = psub.add_parser("set")
    ps.add_argument("--key"); ps.add_argument("--file", required=True); ps.add_argument("--confirmed-by", default="用户")
    ps.set_defaults(func=cmd_profile)
    pl = psub.add_parser("list")
    pl.set_defaults(func=cmd_profile)

    p_pc = sub.add_parser("precheck", help="按 TC/关键词查重")
    p_pc.add_argument("--tcs"); p_pc.add_argument("--tc"); p_pc.add_argument("--keywords")
    p_pc.add_argument("--out"); p_pc.add_argument("--port", type=int); p_pc.add_argument("--fail-on-open-hit", action="store_true")
    p_pc.set_defaults(func=cmd_precheck)

    p_d = sub.add_parser("detail", help="回读单条缺陷详情")
    p_d.add_argument("--code", required=True); p_d.add_argument("--out"); p_d.add_argument("--port", type=int)
    p_d.set_defaults(func=cmd_detail)

    p_q = sub.add_parser("query", help="批量只读查询 + 快照对比（状态跟进）")
    p_q.add_argument("--codes"); p_q.add_argument("--file"); p_q.add_argument("--out"); p_q.add_argument("--diff")
    p_q.add_argument("--with-comments", action="store_true"); p_q.add_argument("--port", type=int)
    p_q.set_defaults(func=cmd_query)

    p_c = sub.add_parser("create", help="按配置档/标题映射创建缺陷（默认 dry-run）")
    p_c.add_argument("--input", required=True); p_c.add_argument("--execute", action="store_true")
    p_c.add_argument("--out-dir"); p_c.add_argument("--port", type=int)
    p_c.set_defaults(func=cmd_create)

    p_cm = sub.add_parser("comment", help="追加评论（默认 dry-run）")
    p_cm.add_argument("--code", required=True); p_cm.add_argument("--content", required=True)
    p_cm.add_argument("--execute", action="store_true"); p_cm.add_argument("--port", type=int)
    p_cm.set_defaults(func=cmd_comment)

    p_ad = sub.add_parser("append-desc", help="追加描述（自动加下划线分隔行+追加时间，默认 dry-run）")
    p_ad.add_argument("--code", required=True); p_ad.add_argument("--file", required=True)
    p_ad.add_argument("--execute", action="store_true"); p_ad.add_argument("--port", type=int)
    p_ad.set_defaults(func=cmd_append_desc)

    p_sf = sub.add_parser("start-fix", help="状态：开始修复（默认 dry-run）")
    p_sf.add_argument("--code", required=True); p_sf.add_argument("--execute", action="store_true"); p_sf.add_argument("--port", type=int)
    p_sf.set_defaults(func=cmd_start_fix)

    p_dl = sub.add_parser("deliver", help="状态：交付测试验证（默认 dry-run）")
    p_dl.add_argument("--code", required=True); p_dl.add_argument("--fix-version-code", required=True)
    p_dl.add_argument("--fix-version-name", required=True); p_dl.add_argument("--content")
    p_dl.add_argument("--execute", action="store_true"); p_dl.add_argument("--port", type=int)
    p_dl.set_defaults(func=cmd_deliver)

    p_cl = sub.add_parser("close", help="状态：验证通过关闭（默认 dry-run）")
    p_cl.add_argument("--code", required=True); p_cl.add_argument("--fix-version-code", required=True)
    p_cl.add_argument("--fix-version-name", required=True); p_cl.add_argument("--content", required=True)
    p_cl.add_argument("--execute", action="store_true"); p_cl.add_argument("--port", type=int)
    p_cl.set_defaults(func=cmd_close)

    p_rt = sub.add_parser("return", help="状态：退回开发修复（默认 dry-run）")
    p_rt.add_argument("--code", required=True); p_rt.add_argument("--content", required=True)
    p_rt.add_argument("--reason", default="ISSUE_NOFIXED"); p_rt.add_argument("--execute", action="store_true"); p_rt.add_argument("--port", type=int)
    p_rt.set_defaults(func=cmd_return)

    p_ro = sub.add_parser("reopen", help="状态：重新打开（接口未实证，走平台界面）")
    p_ro.add_argument("--code", required=True); p_ro.set_defaults(func=cmd_reopen)

    args = ap.parse_args(argv)
    return int(args.func(args) or 0)


if __name__ == "__main__":
    sys.exit(main())
