# -*- coding: utf-8 -*-
"""challenger_preflight.py — 质疑前置机检（零风险档 v1 2026-12-16）

目的：在门禁 A/B 之前，把 12.24 轮1~轮4 实测会反复出现的机械硬伤先清掉：
  1) 报价键台账：费用名称+客户+业务仓+操作仓+物流公司+特殊属性+窗口 同键/窗口重叠；
  2) W1：客户有值 → 业务仓必填且=客户归属仓（测试客户/无法解析记待确认，不静默放行）；
  3) 双结论：预期结果出现“或/以实际为准/若…则…”等两个可判定结果（观察项豁免）；
  4) 跨 TC 引用：预期结果引用其他 TC 编号；
  5) 册头统计：总条数/P0/P1/P2/失效/有效、逐章条数与正文实算一致；
  6) 标题尾标：新章 W08 必须 0，基线历史尾标只报数量。

只读源文件；报告写入 _challenger_preflight.json/.md（--no-write 可关）。
硬性非零退出（--warn-only 时只告警）。预检不替代 A/B 语义复核。

用法：
  python challenger_preflight.py --book <成册.md> --chapter-dir <分章目录> [--customer-map <json>] [--warn-only] [--no-write] [--json]
  python challenger_preflight.py --book <成册.md> --chapter-dir <分章目录> [--new-chapters sH_,sI_] [--w08-baseline <上一版册>] [--fee-names <逗号分隔>] [--flow-names <逗号分隔>]
  python challenger_preflight.py --selftest
"""
import argparse
import glob
import io
import json
import os
import re
import sys
import tempfile

TC_HEAD = re.compile(
    r"(?m)^####\s+(?:~~)?(TC-[A-Za-z0-9-]+)(?:~~)?\s+(.*?)\s*（(P[0-3])）(?:~~)?(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$"
)
CELL_RE = re.compile(r"(?m)^\|\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*\|\s*(.*?)\s*\|\s*$")
XREF_RE = re.compile(r"TC-[A-Za-z0-9-]+")
DATE_RE = re.compile(r"(20\d{2}-\d{2}-\d{2})")
# 短式窗口：2028-04-21~04-25（尾部只写月-日）
DATE_SHORT_RE = re.compile(r"(20\d{2})-(\d{2})-(\d{2})\s*[~至]\s*(\d{2})-(\d{2})")
# 词表默认值保留 12.24 口径；换需求用 --fee-names/--flow-names 覆盖
FEE_PAT = r"业务管理费|流量管理费|面单费"
FLOW_PAT = r"总部收业务仓|总部收操作仓"
FEE_RE = re.compile(FEE_PAT)
FLOW_RE = re.compile(FLOW_PAT)
SPECIAL_RE = re.compile(r"贴单即发")
LOGISTICS_RE = re.compile(r"中通冷链|顺丰速运|京东快递|中通快递|顺丰|京东")
CUSTOMER_CODE_RE = re.compile(r"Q\d{6,}")
CUSTOMER_MAP_RE = re.compile(r"([\u4e00-\u9fa5A-Za-z0-9]+?)（(Q\d{6,})）\s*→\s*([\u4e00-\u9fa5A-Za-z0-9]+?仓)")
CUSTOMER_MAP_RE2 = re.compile(r"(Q\d{6,})\s*→\s*([\u4e00-\u9fa5A-Za-z0-9]+?仓)")

DOUBLE_PATTERNS = [
    r"以实际为准",
    r"以实际系统为准",
    r"以控件实际行为为准",
    r"以实测为准",
    r"无费用行或",
    r"展示空或",
    r"或有",
    r"或对冲",
    r"或拦截",
    r"或钳位",
    r"或按",
    r"或记",
    r"或展示",
    r"或成功",
    r"或失败",
    r"若.{0,24}则",
    r"如果.{0,24}则",
]
OBSERVE_RE = re.compile(r"观察项|观察实际|观察样式|不作\s*PASS|不作PASS|记录实际样式")
# 无 W08 基线时按 TC 前缀猜新章的兜底表（--w08-prefixes 可覆盖）
DEFAULT_W08_PREFIXES = "PKG,PBL,PIM,PQR,PSW"


def read_text(path):
    # errors="replace" 会把非 UTF-8（GBK 等）中文替换成 U+FFFD，由调用方据此告警，避免静默全绿
    return io.open(path, encoding="utf-8-sig", errors="replace").read()


def is_garbled(text):
    return "\ufffd" in text


def split_names(raw):
    return [x.strip() for x in (raw or "").split(",") if x.strip()]


def names_re(raw, default_pat):
    """--fee-names 等逗号分隔词表 → 正则；空则用默认词表。"""
    names = split_names(raw)
    return re.compile("|".join(re.escape(x) for x in names)) if names else re.compile(default_pat)


def is_new_chapter(fname, prefixes):
    """章是否参与新章四项（报价键/W1/双结论/跨引用）；prefixes 为空 = 全部章参与。"""
    if not prefixes:
        return True
    return any(fname.startswith(p) for p in prefixes)


def chapter_files(chapter_dir):
    return [p for p in sorted(glob.glob(os.path.join(chapter_dir, "*.md")))
            if not os.path.basename(p).startswith("_")]


def iter_tcs(text):
    matches = list(TC_HEAD.finditer(text))
    for i, m in enumerate(matches):
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        block = text[start:end]
        cells = {}
        for cm in CELL_RE.finditer(block):
            cells[cm.group(1)] = cm.group(2)
        yield {
            "id": m.group(1),
            "title": m.group(2),
            "prio": m.group(3),
            "line": text[:m.start()].count("\n") + 1,
            "block": block,
            "cells": cells,
            "tombstone": m.group(0).startswith("#### ~~"),
            "heading": m.group(0),
            "invalid": "〔已失效" in m.group(0),
        }


def norm(v):
    if v is None:
        return ""
    v = str(v).strip()
    v = re.sub(r"[（(].*?[）)]", "", v).strip()
    v = v.replace("陆潇雷", "").strip()
    if v in ("", "空", "不选", "未选", "留空", "无", "—", "-"):
        return ""
    return v


def field(text, names):
    for name in names:
        m = re.search(name + r"\s*[=＝:：]\s*([^、；。<>]+)", text)
        if m:
            return m.group(1).strip()
    return ""


def parse_quote_segment(seg, fee_re=None, flow_re=None):
    """解析一段报价定义；返回 (parsed, 未解析原因)。缺失关键字段时 parsed=None。"""
    fee_re = fee_re or FEE_RE
    flow_re = flow_re or FLOW_RE
    fee = field(seg, ["费用名称"]) or (fee_re.search(seg).group(0) if fee_re.search(seg) else "")
    flow = field(seg, ["结算流向"]) or (flow_re.search(seg).group(0) if flow_re.search(seg) else "")
    special = field(seg, ["特殊属性"])
    if not special:
        special = "贴单即发" if SPECIAL_RE.search(seg) else ""
    customer = field(seg, ["客户"])
    business = field(seg, ["业务仓"])
    operation = field(seg, ["操作仓"])
    logistics = field(seg, ["物流公司"])
    dates = DATE_RE.findall(seg)
    if len(dates) < 2:
        # 短式窗口 2028-04-21~04-25：补出完整起止日期
        m = DATE_SHORT_RE.search(seg)
        if m:
            dates = ["%s-%s-%s" % (m.group(1), m.group(2), m.group(3)),
                     "%s-%s-%s" % (m.group(1), m.group(4), m.group(5))]
    # 无标签的斜杠串：业务管理费/总部收业务仓/客户空/业务仓=.../操作仓=...
    if not fee or not flow:
        return None, "未识别的%s，未参与判重：%s" % ("费用名称" if not fee else "结算流向", seg[:100])
    if not customer:
        # 取第一个“客户…”或 Q 码；字符类必须排除空白与中英文逗号，否则 "客户 输入 云仓仓货主 操作仓..." 整句散文会被当客户名
        m = re.search(r"客户[=＝]?\s*([^、；。<>/，,\s]+)", seg)
        if m:
            customer = m.group(1)
        else:
            m = CUSTOMER_CODE_RE.search(seg)
            if m:
                customer = m.group(0)
    if not business:
        m = re.search(r"业务仓[=＝]?\s*([^、；。<>/，,\s]+)", seg)
        if m:
            business = m.group(1)
    if not operation:
        m = re.search(r"操作仓[=＝]?\s*([^、；。<>/，,\s]+)", seg)
        if m:
            operation = m.group(1)
    if not logistics:
        m = LOGISTICS_RE.search(seg)
        if m:
            logistics = m.group(0)
    if not logistics and re.search(r"物流公司\s*空", seg):
        logistics = ""
    # 斜杠串兜底：按 / 切分，识别仓
    parts = [p.strip() for p in re.split(r"[/、]", seg) if p.strip()]
    warehouses = [p for p in parts if ("仓" in p and not p.startswith("业务仓") and not p.startswith("操作仓"))]
    if not business and not operation and warehouses:
        business = warehouses[0]
        operation = warehouses[1] if len(warehouses) > 1 else ""
    if not business:
        for p in parts:
            if p.startswith("业务仓"):
                business = p.split("=")[-1].split("＝")[-1]
    if not operation:
        for p in parts:
            if p.startswith("操作仓"):
                operation = p.split("=")[-1].split("＝")[-1]
    if not logistics:
        for p in parts:
            if p.startswith("物流公司"):
                logistics = p.split("=")[-1].split("＝")[-1]
    if len(dates) < 2:
        return None, "未识别生效窗口（缺起止日期），未参与判重：%s" % seg[:100]
    return {
        "fee": norm(fee),
        "flow": norm(flow),
        "customer": norm(customer),
        "business": norm(business),
        "operation": norm(operation),
        "logistics": norm(logistics),
        "special": norm(special),
        "start": dates[0],
        "end": dates[1],
    }, ""


def extract_quotes(chapter_dir, new_prefixes=None, fee_names="", flow_names=""):
    """返回 {quote_name: {fields, tc, file, line, snippets, is_new}}。"""
    fee_re = names_re(fee_names, FEE_PAT)
    flow_re = names_re(flow_names, FLOW_PAT)
    new_prefixes = new_prefixes or []
    quotes = {}
    warnings = []
    seen_warn = set()
    for path in chapter_files(chapter_dir):
        text = read_text(path)
        fname = os.path.basename(path)
        is_new = is_new_chapter(fname, new_prefixes)
        for tc in iter_tcs(text):
            source = (tc["cells"].get("前置条件", "") + " " + tc["cells"].get("操作步骤", "")).strip()
            if not source:
                continue
            for m in re.finditer(r"(TEST_[A-Za-z0-9_]+)", source):
                name = m.group(1)
                start = m.start()
                tail = source[start:start + 420]
                # 截到下一个句号/分号/<br>
                seg = re.split(r"[；。]|<br\s*/?>", tail, maxsplit=1)[0]
                if "：" in seg or ":" in seg:
                    seg = re.split(r"[：:]", seg, maxsplit=1)[1]
                # 纯名称引用（无字段）不判重，避免“已存在 TEST_xxx”噪声
                if "费用名称" not in seg and "=" not in seg and "＝" not in seg:
                    continue
                parsed, reason = parse_quote_segment(seg, fee_re, flow_re)
                if not parsed:
                    # 解析不出就不参与判重，但要留下痕迹（同一片段只报一次）；
                    # 只对“看起来是报价定义”的片段告警，避免规则陈述句刷屏
                    looks_like_quote = bool(re.search(r"费用名称|结算流向", seg) or DATE_RE.search(seg)
                                            or DATE_SHORT_RE.search(seg))
                    if looks_like_quote and (fname, reason) not in seen_warn:
                        seen_warn.add((fname, reason))
                        warnings.append({
                            "check": "quote_parse",
                            "tc": tc["id"],
                            "file": fname,
                            "line": tc["line"],
                            "msg": reason,
                        })
                    continue
                rec = quotes.get(name)
                # 同名多处引用时取字段最全的一条（共享数据引用常缺字段）
                score = sum(1 for v in parsed.values() if str(v).strip())
                if rec is None or score > rec.get("score", 0):
                    if rec is not None and is_new and rec["fields"] != parsed:
                        warnings.append({
                            "check": "quote_conflict",
                            "tc": tc["id"], "file": fname, "line": tc["line"],
                            "msg": "同名报价 %s 定义不一致（保留字段最全版本；本次 %s）" % (name, parsed),
                        })
                    quotes[name] = {"name": name, "fields": parsed, "tc": tc["id"], "file": fname,
                                    "line": tc["line"], "snippets": [seg[:160]], "score": score,
                                    "is_new": is_new}
                else:
                    rec["snippets"].append(seg[:160])
    return quotes, warnings


def check_quote_keys(quotes):
    hard = []
    warn = []
    groups = {}
    for name, rec in quotes.items():
        f = rec["fields"]
        key = (f["fee"], f["customer"], f["business"], f["operation"], f["logistics"], f["special"])
        groups.setdefault(key, []).append(rec)
    for key, recs in groups.items():
        if len(recs) < 2:
            continue
        for i in range(len(recs)):
            for j in range(i + 1, len(recs)):
                a, b = recs[i], recs[j]
                if a["name"] == b["name"]:
                    continue
                # 报价键硬门只扫参与章（--new-chapters；默认全部章参与）
                if not (a.get("is_new") or b.get("is_new")):
                    continue
                # 区间相接允许（旧失效日=新生效日）；严格重叠才算撞车
                if a["fields"]["start"] < b["fields"]["end"] and b["fields"]["start"] < a["fields"]["end"]:
                    hard.append({
                        "check": "quote_key",
                        "tc": "%s / %s" % (a["tc"], b["tc"]),
                        "file": "%s / %s" % (a["file"], b["file"]),
                        "line": "%s / %s" % (a["line"], b["line"]),
                        "msg": "报价同键且窗口重叠：%s ↔ %s；键=%s；窗=%s~%s ↔ %s~%s" % (
                            a["name"], b["name"], "|".join(key),
                            a["fields"]["start"], a["fields"]["end"], b["fields"]["start"], b["fields"]["end"]),
                    })
                else:
                    warn.append({
                        "check": "quote_key_nonoverlap",
                        "tc": "%s / %s" % (a["tc"], b["tc"]),
                        "file": "%s / %s" % (a["file"], b["file"]),
                        "line": "%s / %s" % (a["line"], b["line"]),
                        "msg": "报价同键但窗口不重叠（允许，确认是否刻意）：%s ↔ %s" % (a["name"], b["name"]),
                    })
    return hard, warn


def parse_customer_map(chapter_dir):
    """从 sA/PRE-02 解析 客户→归属仓；返回 (code_map, name_map)。"""
    code_map, name_map = {}, {}
    for path in chapter_files(chapter_dir):
        text = read_text(path)
        for m in CUSTOMER_MAP_RE.finditer(text):
            name, code, wh = m.group(1), m.group(2), m.group(3)
            code_map[code] = wh
            name_map[name] = wh
        for m in CUSTOMER_MAP_RE2.finditer(text):
            code_map.setdefault(m.group(1), m.group(2))
    return code_map, name_map


def resolve_warehouse(customer, code_map, name_map):
    if not customer:
        return ""
    m = CUSTOMER_CODE_RE.search(customer)
    if m and m.group(0) in code_map:
        return code_map[m.group(0)]
    if customer in name_map:
        return name_map[customer]
    # 前缀匹配：客户名+序号
    for name, wh in sorted(name_map.items(), key=lambda x: -len(x[0])):
        if customer.startswith(name):
            return wh
    return ""


def check_w1(quotes, chapter_dir, customer_map_path=None):
    code_map, name_map = parse_customer_map(chapter_dir)
    hard, warn = [], []
    if customer_map_path:
        if not os.path.isfile(customer_map_path):
            warn.append({"check": "customer_map", "tc": "-", "file": os.path.basename(customer_map_path),
                         "line": 0, "msg": "--customer-map 不存在，客户归属仓只按分章解析"})
        else:
            try:
                extra = json.load(io.open(customer_map_path, encoding="utf-8-sig"))
                for k, v in (extra.get("code_map") or {}).items():
                    code_map[k] = v
                for k, v in (extra.get("name_map") or {}).items():
                    name_map[k] = v
            except Exception as e:
                warn.append({"check": "customer_map", "tc": "-", "file": os.path.basename(customer_map_path),
                             "line": 0, "msg": "--customer-map 解析失败（已忽略）：%s" % e})
    for name, rec in quotes.items():
        if not rec.get("is_new"):
            continue
        f = rec["fields"]
        customer = f["customer"]
        if not customer:
            continue
        if "TEST_" in customer:
            warn.append({
                "check": "w1_test_customer",
                "tc": rec["tc"], "file": rec["file"], "line": rec["line"],
                "msg": "测试客户 %s：W1 跳过（需在 PRE 登记归属仓）" % customer,
            })
            continue
        wh = resolve_warehouse(customer, code_map, name_map)
        if not wh:
            hard.append({
                "check": "w1_unresolved",
                "tc": rec["tc"], "file": rec["file"], "line": rec["line"],
                "msg": "客户 %s 归属仓未登记，无法验证 W1（补 PRE-02 或 --customer-map）" % customer,
            })
            continue
        if not f["business"]:
            hard.append({
                "check": "w1_missing_business",
                "tc": rec["tc"], "file": rec["file"], "line": rec["line"],
                "msg": "客户 %s 有值但业务仓为空（应=%s）" % (customer, wh),
            })
        elif norm(f["business"]) != norm(wh):
            hard.append({
                "check": "w1_wrong_business",
                "tc": rec["tc"], "file": rec["file"], "line": rec["line"],
                "msg": "客户 %s 业务仓=%s，应为归属仓=%s" % (customer, f["business"], wh),
            })
    return hard, warn


def check_double_conclusion(tcs):
    hard, warn = [], []
    for tc in tcs:
        if not tc.get("is_new"):
            continue
        expected = tc["cells"].get("预期结果", "")
        if not expected:
            continue
        # 观察项豁免只看“预期结果”这一格；标题/判断依据提到观察项不算
        observe = bool(OBSERVE_RE.search(expected))
        for pat in DOUBLE_PATTERNS:
            m = re.search(pat, expected)
            if not m:
                continue
            item = {
                "check": "double_conclusion",
                "tc": tc["id"], "file": tc.get("file", ""), "line": tc["line"],
                "msg": "预期结果双结论『%s』：%s" % (m.group(0), expected[:120]),
            }
            if observe:
                warn.append(item)
            else:
                hard.append(item)
            break
    return hard, warn


def check_xref(tcs):
    hard = []
    for tc in tcs:
        if not tc.get("is_new"):
            continue
        expected = tc["cells"].get("预期结果", "")
        for m in XREF_RE.finditer(expected):
            if m.group(0) == tc["id"]:
                continue  # 自引用（本用例 TC-xxx）
            if re.search(r"见\s*$", expected[:m.start()]):
                continue  # 指针式引用（见 TC-xxx）不是跨引用结论
            hard.append({
                "check": "xref",
                "tc": tc["id"], "file": tc.get("file", ""), "line": tc["line"],
                "msg": "预期结果跨引用 %s" % m.group(0),
            })
            break
    return hard


def check_header(book_path, w08_baseline=None, w08_prefixes=""):
    hard, warn = [], []
    if not book_path or not os.path.isfile(book_path):
        return hard, warn, {}
    text = read_text(book_path)
    if is_garbled(text):
        warn.append({"check": "encoding", "tc": "-", "file": os.path.basename(book_path), "line": 0,
                     "msg": "%s 非 UTF-8（含乱码替换符），册头统计与尾标检查已失效" % os.path.basename(book_path)})
    tcs = [t for t in iter_tcs(text) if not t.get("tombstone")]
    total = len(tcs)
    prio = {p: sum(1 for t in tcs if t["prio"] == p) for p in ("P0", "P1", "P2", "P3")}
    invalid = sum(1 for t in tcs if t.get("invalid"))
    effective = total - invalid
    # 摘要块
    m = re.search(r"\|\s*\*\*用例总数\*\*\s*\|\s*\*\*(\d+)\*\*\s*\|\s*P0=(\d+)/P1=(\d+)/P2=(\d+)/P3=(\d+)", text)
    if m:
        vals = [int(m.group(i)) for i in range(1, 6)]
        if vals[0] != total or vals[1] != prio["P0"] or vals[2] != prio["P1"] or vals[3] != prio["P2"] or vals[4] != prio["P3"]:
            hard.append({"check": "header_summary", "tc": "-", "file": os.path.basename(book_path), "line": text[:m.start()].count("\n") + 1,
                         "msg": "册头摘要 %s 与实算 总%d/P0=%d/P1=%d/P2=%d/P3=%d 不一致" % (vals, total, prio["P0"], prio["P1"], prio["P2"], prio["P3"])})
    else:
        warn.append({"check": "header_summary", "tc": "-", "file": os.path.basename(book_path), "line": 0, "msg": "未找到册头统计摘要（可忽略）"})
    # 静态总条数行
    m = re.search(r"\*\*总条数\*\*：\*\*(\d+)\*\*（P0\s*(\d+)\s*条\s*/\s*P1\s*(\d+)\s*条\s*/\s*P2\s*(\d+)\s*条；已失效\s*(\d+)\s*条，有效\s*(\d+)\s*条", text)
    if m:
        vals = [int(m.group(i)) for i in range(1, 7)]
        exp = [total, prio["P0"], prio["P1"], prio["P2"], invalid, effective]
        if vals != exp:
            hard.append({"check": "header_static", "tc": "-", "file": os.path.basename(book_path), "line": text[:m.start()].count("\n") + 1,
                         "msg": "总条数行 %s 与实算 %s 不一致" % (vals, exp)})
    else:
        warn.append({"check": "header_static", "tc": "-", "file": os.path.basename(book_path), "line": 0,
                     "msg": "未找到静态总条数行（无法核对失效/有效数）"})
    # 章条数
    chapters = list(re.finditer(r"(?m)^##\s+([一二三四五六七八九十百零〇\d]+)、(.*?)（(\d+)\s*条）\s*$", text))
    for i, cm in enumerate(chapters):
        # 以下一个任意 ## 章头为界，避免未匹配章头导致跨章计数
        nxt = re.search(r"(?m)^##\s+", text[cm.end():])
        end = cm.end() + nxt.start() if nxt else len(text)
        actual = len([x for x in iter_tcs(text[cm.end():end]) if not x.get("tombstone")])
        if actual != int(cm.group(3)):
            hard.append({"check": "chapter_count", "tc": "-", "file": os.path.basename(book_path), "line": text[:cm.start()].count("\n") + 1,
                         "msg": "章「%s」声明 %s 条、实算 %d 条" % (cm.group(1), cm.group(3), actual)})
    # W08 标题尾标（已失效用例自带〔已失效…〕尾标，不算新章尾标）
    w08 = [t for t in tcs if not t.get("invalid") and "〔" in t.get("heading", "")]
    if w08_baseline and os.path.isfile(w08_baseline):
        base_tcs = [x for x in iter_tcs(read_text(w08_baseline)) if not x.get("tombstone")]
        base_w08 = {x["id"] for x in base_tcs if not x.get("invalid") and "〔" in x.get("heading", "")}
        new_w08 = [t for t in w08 if t["id"] not in base_w08]
    else:
        # 无基线时按新章前缀兜底；--w08-prefixes 或 PREFLIGHT_NEW_PREFIXES 覆盖
        prefixes = split_names(w08_prefixes or os.environ.get("PREFLIGHT_NEW_PREFIXES") or DEFAULT_W08_PREFIXES)
        warn.append({"check": "w08_prefix_fallback", "tc": "-", "file": os.path.basename(book_path), "line": 0,
                     "msg": "无 W08 基线，按前缀 %s 猜新章（建议补 --w08-baseline）" % ",".join(prefixes)})
        new_w08 = [t for t in w08 if any(t["id"].startswith("TC-%s-" % p) for p in prefixes)]
    if new_w08:
        for t in new_w08:
            hard.append({"check": "w08_new", "tc": t["id"], "file": os.path.basename(book_path), "line": t["line"], "msg": "新章标题带说明性尾标：%s" % t["title"][:80]})
    stats = {"total": total, "prio": prio, "invalid": invalid, "effective": effective, "w08": len(w08), "w08_new": len(new_w08), "chapters": len(chapters)}
    return hard, warn, stats


def scan(book_path, chapter_dir, customer_map=None, w08_baseline=None,
         new_chapters="", w08_prefixes="", fee_names="", flow_names=""):
    hard, warn = [], []
    new_prefixes = split_names(new_chapters)
    quotes, qwarn = extract_quotes(chapter_dir, new_prefixes, fee_names, flow_names)
    warn += qwarn
    h, w = check_quote_keys(quotes)
    hard += h; warn += w
    h, w = check_w1(quotes, chapter_dir, customer_map)
    hard += h; warn += w
    tcs = []
    for path in chapter_files(chapter_dir):
        fname = os.path.basename(path)
        text = read_text(path)
        is_new = is_new_chapter(fname, new_prefixes)
        if not is_new:
            # 未参与检查的章必须留痕，不能静默当作全绿
            warn.append({"check": "chapter_skipped", "tc": "-", "file": fname, "line": 0,
                         "msg": "基线章 %s 未参与报价键/W1/双结论/跨引用（--new-chapters 未包含）" % fname})
        if is_garbled(text):
            warn.append({"check": "encoding", "tc": "-", "file": fname, "line": 0,
                         "msg": "%s 非 UTF-8（含乱码替换符），本章检查已失效" % fname})
        for tc in iter_tcs(text):
            tc["file"] = fname
            tc["is_new"] = is_new
            tcs.append(tc)
    dh, dw = check_double_conclusion(tcs)
    hard += dh
    warn += dw
    hard += check_xref(tcs)
    h, w, stats = check_header(book_path, w08_baseline, w08_prefixes)
    hard += h; warn += w
    return {"ok": not hard, "hard": hard, "warn": warn, "stats": stats, "quotes": len(quotes)}


def render_md(result):
    lines = ["# 质疑前置机检报告", "", "> 只读源文件；硬性非零=先修再派 A/B。预检不替代 A/B 语义复核。", ""]
    stats = result.get("stats") or {}
    lines += ["## 统计", "", "| 项 | 值 |", "| --- | --- |",
              "| 报价定义 | %s |" % result.get("quotes", 0),
              "| 总条数 | %s |" % stats.get("total", "?"),
              "| P0/P1/P2 | %s/%s/%s |" % (stats.get("prio", {}).get("P0", "?"), stats.get("prio", {}).get("P1", "?"), stats.get("prio", {}).get("P2", "?")),
              "| 失效/有效 | %s/%s |" % (stats.get("invalid", "?"), stats.get("effective", "?")),
              "| W08 基线/新章 | %s/%s |" % (stats.get("w08", "?"), stats.get("w08_new", "?")), ""]
    for label, key in (("硬性", "hard"), ("提醒", "warn")):
        items = result.get(key) or []
        lines += ["## %s（%d）" % (label, len(items)), ""]
        if not items:
            lines += ["无", ""]
            continue
        lines += ["| # | 检查 | TC | 文件 | 行 | 一句话 |", "| ---: | --- | --- | --- | ---: | --- |"]
        for i, it in enumerate(items, 1):
            lines.append("| %d | %s | %s | %s | %s | %s |" % (
                i, it.get("check", ""), it.get("tc", ""), it.get("file", ""), it.get("line", ""), str(it.get("msg", "")).replace("|", "\\|")))
        lines.append("")
    return "\n".join(lines)


def selftest():
    with tempfile.TemporaryDirectory() as td:
        sA = os.path.join(td, "sH_测试.md")
        text = """## 一、测试（5 条）

#### TC-T-01 报价A（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. 已存在报价 TEST_Q01：费用名称=面单费、结算流向=总部收业务仓、客户=Q20261104007、业务仓=陆潇雷上海青浦仓、操作仓=陆潇雷上海青浦仓、物流公司空、特殊属性空、生效 2028-01-01~2028-12-31；2. 共享客户：陆潇雷上海青浦仓客户（Q20261104007）→陆潇雷上海青浦仓 |
| 操作步骤 | 1. 查询 |
| 预期结果 | 1. 展示 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |

#### TC-T-02 报价B（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. 已存在报价 TEST_Q02：费用名称=面单费、结算流向=总部收业务仓、客户=Q20261104007、业务仓=陆潇雷上海青浦仓、操作仓=陆潇雷上海青浦仓、物流公司空、特殊属性空、生效 2028-06-01~2028-12-31 |
| 操作步骤 | 1. 查询 |
| 预期结果 | 1. 展示 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |

#### TC-T-03 W1（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. 已存在报价 TEST_Q03：费用名称=面单费、结算流向=总部收业务仓、客户=Q20261104007、业务仓=陆潇雷上海金山仓、操作仓空、物流公司空、特殊属性空、生效 2029-01-01~2029-12-31 |
| 操作步骤 | 1. 查询 |
| 预期结果 | 1. 展示 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |

#### TC-T-04 双结论（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. 已存在报价 TEST_Q04：费用名称=面单费、结算流向=总部收业务仓、客户空、业务仓=陆潇雷上海青浦仓、操作仓空、物流公司空、特殊属性空、生效 2029-02-01~2029-02-28 |
| 操作步骤 | 1. 查询 |
| 预期结果 | 1. 账单展示空或对冲后净额 0 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |

#### TC-T-05 跨引用（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. 已存在报价 TEST_Q05：费用名称=面单费、结算流向=总部收业务仓、客户空、业务仓=陆潇雷上海青浦仓、操作仓空、物流公司空、特殊属性空、生效 2029-03-01~2029-03-31 |
| 操作步骤 | 1. 查询 |
| 预期结果 | 1. 对照 TC-T-01 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |
"""
        io.open(sA, "w", encoding="utf-8", newline="\n").write(text)
        book = os.path.join(td, "book.md")
        io.open(book, "w", encoding="utf-8", newline="\n").write("""# T

> | **用例总数** | **5** | P0=5/P1=0/P2=0/P3=0 |
> | ↳ 已失效 | 0 | - |
> | ↳ 有效可执行 | 5 | - |

> - **总条数**：**5**（P0 5 条 / P1 0 条 / P2 0 条；已失效 0 条，有效 5 条）

## 一、测试（5 条）
""")
        res = scan(book, td)
        checks = {h["check"] for h in res["hard"]}
        assert "quote_key" in checks, checks
        assert "w1_wrong_business" in checks, checks
        assert "double_conclusion" in checks, checks
        assert "xref" in checks, checks
        print("[SELFTEST] OK hard=%d warn=%d checks=%s" % (len(res["hard"]), len(res["warn"]), sorted(checks)))
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--chapter-dir")
    ap.add_argument("--customer-map")
    ap.add_argument("--w08-baseline", help="上一版已签发册；W08 新增尾标按基线 diff 判硬")
    ap.add_argument("--new-chapters", default="",
                    help="参与报价键/W1/双结论/跨引用的章前缀，逗号分隔；空=全部章参与")
    ap.add_argument("--w08-prefixes", default="",
                    help="无 --w08-baseline 时按 TC 前缀猜新章；空=默认 %s" % DEFAULT_W08_PREFIXES)
    ap.add_argument("--fee-names", default="", help="费用名称词表，逗号分隔；空=默认 12.24 口径")
    ap.add_argument("--flow-names", default="", help="结算流向词表，逗号分隔；空=默认 12.24 口径")
    ap.add_argument("--out-json")
    ap.add_argument("--out-md")
    ap.add_argument("--out-dir")
    ap.add_argument("--no-write", action="store_true")
    ap.add_argument("--warn-only", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.book or not a.chapter_dir:
        ap.error("--book/--chapter-dir 必填")
    if not os.path.isfile(a.book):
        print("[ERROR] 成册不存在：%s" % a.book)
        return 2
    if not os.path.isdir(a.chapter_dir):
        print("[ERROR] 分章目录不存在：%s" % a.chapter_dir)
        return 2
    if a.w08_baseline and not os.path.isfile(a.w08_baseline):
        print("[ERROR] --w08-baseline 不存在：%s" % a.w08_baseline)
        return 2
    result = scan(a.book, a.chapter_dir, a.customer_map, a.w08_baseline,
                  a.new_chapters, a.w08_prefixes, a.fee_names, a.flow_names)
    if not a.no_write:
        out_dir = a.out_dir or a.chapter_dir
        out_json = a.out_json or os.path.join(out_dir, "_challenger_preflight.json")
        out_md = a.out_md or os.path.join(out_dir, "_challenger_preflight.md")
        try:
            for p in (out_json, out_md):
                os.makedirs(os.path.dirname(os.path.abspath(p)), exist_ok=True)
            io.open(out_json, "w", encoding="utf-8", newline="\n").write(json.dumps(result, ensure_ascii=False, indent=1) + "\n")
            io.open(out_md, "w", encoding="utf-8", newline="\n").write(render_md(result) + "\n")
        except OSError as e:
            print("[ERROR] 报告写入失败：%s" % e)
            return 2
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=1))
    else:
        print("=== 质疑前置机检 ===")
        print("报价定义=%d 硬性=%d 提醒=%d" % (result["quotes"], len(result["hard"]), len(result["warn"])))
        for it in result["hard"][:20]:
            print("[HARD] %s %s %s:%s %s" % (it["check"], it["tc"], it["file"], it["line"], it["msg"][:160]))
        for it in result["warn"][:10]:
            print("[WARN] %s %s %s:%s %s" % (it["check"], it["tc"], it["file"], it["line"], it["msg"][:160]))
        # 有提醒就不算全绿（如非 UTF-8、未参与章），避免“静默全绿”
        if result["hard"]:
            concl = "需修 %d 项" % len(result["hard"])
        elif result["warn"]:
            concl = "硬性 0，%d 条提醒待看" % len(result["warn"])
        else:
            concl = "全绿"
        print("结论：%s（预检不替代 A/B）%s" % (concl,
                                            "（--warn-only：仅提醒，退出码 0）" if a.warn_only else ""))
    return 0 if result["ok"] or a.warn_only else 1


if __name__ == "__main__":
    sys.exit(main())
