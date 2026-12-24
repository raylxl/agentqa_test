# -*- coding: utf-8 -*-
"""policy_key_scan.py — 跨章造数政策键冲突扫描（v1 2026-12-15）

目的：把"造数不可共存"类硬伤在质疑前机器扫出来（货量考核政策 12.24 轮2/轮3 实证：
06-18 vs 06-04、03-21 vs 02-06、03-22 vs 02-07/09 等多组同键冲突，人工复检才发现）。

口径（本域，Q2 修正 2026-12-17）：
- 判重五键＝时间点（生效区间是否重叠，含首尾日）＋被考核机构＋考核机构＋剔除目的分拨（集合完全相等）
  ＋产品类型（两个"全部"冲突；精确集合有交集冲突；"全部" vs 精确放行）。
- 考核来源不参与判重键：同五键异来源同样**不可并存**（同一条信息只能属上一站或首分拨之一），
  正是本扫描要拦的 hard；来源仅输出便于定位。
- 考核维度不入键（同键不同维度仍拦），故不参与冲突判定，仅输出。
- 生效区间：支持绝对日期（2026-10-02 至 2026-11-01 / 2026-11-01~11-30）、
  相对执行日（执行后第N日 / 执行当日+N 天 / 执行次日 / 执行前一日），统一换算为"相对执行日的天数"；
  绝对日期按 --exec-date（默认今天）换算。区间含首尾日。
- 分类：任一侧为判重/重复/副本/预置/拦截类用例 → intentional（可解释，WARN）；
  双方均为普通背景造数 → hard（FAIL）。同名政策在两处定义不同 → name-redefined（FAIL）。

用法：
  python policy_key_scan.py --book <成册.md> [--exec-date 2026-12-15] [--skip-chapter 02] [--strict] [--json]
  python policy_key_scan.py --selftest

退出码：0=无 hard（intentional 仅告警）；1=有 hard（--strict 时 intentional 也算）；2=输入错误。
"""
import argparse
import datetime as _dt
import io
import json
import os
import re
import sys

POLICY_RE = re.compile(r"(TESTHL[-A-Z0-9]+)")
TC_RE = re.compile(r"(?m)^####\s+(TC-[A-Za-z0-9-]+)\s+(.*?)\s*（(P[0-3])）(?:~~)?(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$")
CELL_RE = re.compile(r"(?m)^\|\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*\|\s*(.*?)\s*\|\s*$")
INTENT_RE = re.compile(r"判重|重复|副本|预置|拦截|不允许|上限")
ABS_DATE_RE = re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})")
REL_AFTER_RE = re.compile(r"执行后第\s*(\d+)\s*日")
REL_DAY_RE = re.compile(r"执行当日\s*(?:([+\-])\s*(\d+)\s*(?:天|日)?)?")
FIELD_KEYS = [
    ("owner", r"被考核机构"),
    ("assessor", r"(?<!被)考核机构"),
    ("exclude", r"剔除目的分拨"),
    ("product", r"产品类型"),
    ("dim", r"考核维度"),
    ("source", r"考核来源"),
    ("interval", r"生效区间"),
    ("start", r"生效日期"),
    ("end", r"失效日期"),
]
DIM_VALUES = ("重量", "单量")
SOURCE_VALUES = ("寄件网点", "上一站", "首分拨")


def _strip(s):
    return re.sub(r"^[\s=：:，,；;。]+|[\s=：:，,；;。]+$", "", s or "")


def _codes(s):
    return set(re.findall(r"\d{5,7}", s or ""))


def _parse_interval(text, exec_date):
    """→ (start_offset, end_offset) 相对执行日天数；解析不出→None。"""
    text = text or ""
    # 绝对日期（含首尾）
    dates = []
    for m in ABS_DATE_RE.finditer(text):
        try:
            dates.append(_dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))))
        except ValueError:
            pass
    # 2026-11-01~11-30 简写
    m = re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})\s*(?:至|~|到)\s*(\d{1,2})-(\d{1,2})", text)
    if m:
        try:
            dates = [_dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))),
                     _dt.date(int(m.group(1)), int(m.group(4)), int(m.group(5)))]
        except ValueError:
            pass
    if len(dates) >= 2:
        a, b = dates[0], dates[1]
        return (a - exec_date).days, (b - exec_date).days
    # 相对执行日
    rel = [int(x) for x in REL_AFTER_RE.findall(text)]
    if len(rel) >= 2:
        return rel[0], rel[1]
    if len(rel) == 1:
        return rel[0], rel[0]
    m = REL_DAY_RE.search(text)
    if m:
        sign = -1 if m.group(1) == "-" else 1
        n = int(m.group(2)) if m.group(2) else 0
        # 执行当日+31 天 / 执行当日~+30
        extra = re.findall(r"(?:^|[~至，,；;])\s*([+\-]?\d+)\s*(?:天|日)", text)
        if extra:
            end = int(extra[-1])
            return sign * n, end
        return sign * n, sign * n
    if "执行次日" in text:
        return 1, 1
    if "执行前一日" in text:
        return -1, -1
    return None


def _split_fields(seg):
    """按字段关键词切段 → {key: value}（后出现的同名键覆盖前者）。"""
    hits = []
    for key, pat in FIELD_KEYS:
        for m in re.finditer(pat, seg):
            hits.append((m.start(), m.end(), key))
    hits.sort()
    out = {}
    for i, (_s, e, key) in enumerate(hits):
        nxt = hits[i + 1][0] if i + 1 < len(hits) else len(seg)
        val = _strip(seg[e:nxt])
        if key not in out and val:
            out[key] = val
    return out


def _parse_policy(seg, exec_date):
    f = _split_fields(seg)
    p = {"owner": None, "assessor": None, "exclude": set(), "product": None,
         "dim": None, "source": None, "interval": None, "raw_keys": f}
    if f.get("owner"):
        c = _codes(f["owner"])
        p["owner"] = sorted(c)[0] if c else _strip(f["owner"])
    if f.get("assessor"):
        c = _codes(f["assessor"])
        p["assessor"] = sorted(c)[0] if c else _strip(f["assessor"])
    if f.get("exclude") is not None:
        p["exclude"] = set() if "空" in f["exclude"] else _codes(f["exclude"])
    if f.get("product"):
        vals = [x for x in re.split(r"[,，、/]", f["product"]) if x]
        p["product"] = "ALL" if any("全部" in x for x in vals) else set(x.strip() for x in vals)
    if f.get("dim"):
        p["dim"] = next((d for d in DIM_VALUES if d in f["dim"]), _strip(f["dim"]))
    if f.get("source"):
        p["source"] = next((s for s in SOURCE_VALUES if s in f["source"]), _strip(f["source"]))
    iv = f.get("interval") or ""
    if not iv and (f.get("start") or f.get("end")):
        iv = "%s 至 %s" % (f.get("start", ""), f.get("end", ""))
    p["interval"] = _parse_interval(iv, exec_date)
    return p


def _products_conflict(a, b):
    if a is None or b is None:
        return False
    if a == "ALL" and b == "ALL":
        return True
    if a == "ALL" or b == "ALL":
        return False
    return bool(set(a) & set(b))


def _overlap(iv1, iv2):
    if not iv1 or not iv2:
        return False
    return max(iv1[0], iv2[0]) <= min(iv1[1], iv2[1])


def scan_book(book_path, exec_date=None, skip_chapter=None):
    exec_date = exec_date or _dt.date.today()
    text = io.open(book_path, encoding="utf-8-sig", errors="replace").read()
    chapters = re.split(r"(?m)^(##\s+\d{2}、.*)$", text)
    blocks = []
    for i in range(1, len(chapters), 2):
        head, body = chapters[i], chapters[i + 1]
        m = re.match(r"##\s+(\d{2})、", head)
        ch = m.group(1) if m else "??"
        if skip_chapter and ch == skip_chapter:
            continue
        for mm in TC_RE.finditer(body):
            tc, title, prio = mm.group(1), mm.group(2), mm.group(3)
            start = mm.end()
            nxt = TC_RE.search(body, start)
            block = body[start:nxt.start() if nxt else len(body)]
            cells = dict(CELL_RE.findall(block))
            pre = cells.get("前置条件", "")
            basis = cells.get("判断依据", "")
            blocks.append({"ch": ch, "tc": tc, "title": title, "prio": prio,
                           "pre": pre, "intent": bool(INTENT_RE.search(title + " " + basis))})
    # 1) 逐块解析：同名在一块的多次出现合并字段；副本名单独成键
    issues, unparsed = [], []
    block_defs = []   # [{tc,ch,name,key,interval,dim,intent}]
    for b in blocks:
        pre = b["pre"]
        names = list(POLICY_RE.finditer(pre))
        segs = {}
        for idx, nm in enumerate(names):
            name = nm.group(1)
            tail = pre[nm.end(): nm.end() + 8]
            if "副本" in tail:
                name = name + "（副本）"
            seg = pre[nm.start(): names[idx + 1].start() if idx + 1 < len(names) else len(pre)]
            segs.setdefault(name, []).append(seg)
        # 短名别名（TESTHLG031 → G031）补充分段：**别名段优先**（全名段可能先含同句另一政策的字段）
        for name in list(segs):
            alias = name[len("TESTHL"):] if name.startswith("TESTHL") else ""
            if len(alias) < 2:
                continue
            alias_segs = []
            for am in re.finditer(r"(?<![A-Za-z0-9])" + re.escape(alias) + r"(?![0-9])", pre):
                if am.start() >= 6 and pre[am.start() - 6:am.start()] == "TESTHL":
                    continue
                # 别名段必须在下一个“政策”前截断，防止跨到下一政策的字段
                nx = re.search(r"[；;。]\s*政策", pre[am.end():])
                end = am.end() + (nx.start() if nx else 320)
                alias_segs.append(pre[am.start(): min(end, am.start() + 320)])
            if alias_segs:
                segs[name] = alias_segs + segs[name]
        # “其余字段相同”共享字段兜底
        shared = {}
        ms = re.search(r"其余字段(?:相同|同)[:：]?", pre)
        if ms:
            shared = _parse_policy(pre[ms.end():], exec_date)
        for name, ss in segs.items():
            p = _parse_policy("；".join(ss), exec_date)
            for k in ("owner", "assessor", "source", "dim"):
                if p.get(k) is None and shared.get(k) is not None:
                    p[k] = shared[k]
            if not p.get("exclude") and shared.get("exclude"):
                p["exclude"] = shared["exclude"]
            if p.get("product") is None and shared.get("product") is not None:
                p["product"] = shared["product"]
            if p["owner"] is None or p["interval"] is None:
                block_defs.append({"tc": b["tc"], "ch": b["ch"], "name": name, "key": None,
                                   "interval": None, "dim": p["dim"], "source": p["source"],
                                   "intent": b["intent"]})
                continue
            key = (p["owner"], p["assessor"], tuple(sorted(p["exclude"])),
                   p["product"] if p["product"] == "ALL" else tuple(sorted(p["product"] or [])))
            block_defs.append({"tc": b["tc"], "ch": b["ch"], "name": name, "key": key,
                               "interval": p["interval"], "dim": p["dim"], "source": p["source"],
                               "intent": b["intent"]})
    # 2) 全局定义 + 引用继承
    known = {}
    for rec in block_defs:
        name = rec["name"]
        if "（副本）" in name:
            continue
        if rec["key"] is None:
            continue
        if name in known:
            if known[name]["key"] != rec["key"] or known[name]["interval"] != rec["interval"]:
                issues.append(("name-redefined", known[name], rec))
        else:
            known[name] = rec
    for rec in block_defs:
        if rec["key"] is None:
            if rec["name"] in known:
                rec["key"] = known[rec["name"]]["key"]
                rec["interval"] = known[rec["name"]]["interval"]
            else:
                unparsed.append((rec["tc"], rec["name"]))
    # 3) 以唯一定义两两判冲突（副本不参与）
    uniq = {}
    for rec in block_defs:
        if rec["key"] is None or "（副本）" in rec["name"]:
            continue
        uniq.setdefault(rec["name"], rec)
    recs = list(uniq.values())
    for i in range(len(recs)):
        for j in range(i + 1, len(recs)):
            a, b = recs[i], recs[j]
            if a["key"] != b["key"]:
                continue
            if not _overlap(a["interval"], b["interval"]):
                continue
            level = "intentional" if (a["intent"] or b["intent"]) else "hard"
            issues.append((level, a, b))
    return issues, unparsed, len(blocks)


def _fmt(rec):
    src = rec.get("source")
    return "%s[%s] %s%s" % (rec["tc"], rec["ch"], rec["name"], "（来源=%s）" % src if src else "")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--exec-date", help="YYYY-MM-DD；默认今天")
    ap.add_argument("--skip-chapter")
    ap.add_argument("--strict", action="store_true", help="intentional 也计失败")
    ap.add_argument("--warn-only", action="store_true", help="任何冲突都只告警（预检信息位用）")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.book or not os.path.isfile(a.book):
        print("[ERROR] --book 不存在")
        return 2
    ex = None
    if a.exec_date:
        y, m, d = [int(x) for x in a.exec_date.split("-")]
        ex = _dt.date(y, m, d)
    issues, unparsed, nblocks = scan_book(a.book, ex, a.skip_chapter)
    hard = [x for x in issues if x[0] == "hard" or x[0] == "name-redefined"]
    intent = [x for x in issues if x[0] == "intentional"]
    if a.json:
        print(json.dumps({"blocks": nblocks, "hard": len(hard), "intentional": len(intent),
                          "unparsed": unparsed[:50], "issues": [
                              {"level": lv, "a": _fmt(x), "b": _fmt(y),
                               "interval": [x["interval"], y["interval"]]}
                              for lv, x, y in issues]}, ensure_ascii=False, indent=1))
    else:
        print("=== 造数政策键冲突扫描 ===")
        print("扫描 TC=%d；hard=%d；intentional=%d；未解析=%d" % (nblocks, len(hard), len(intent), len(unparsed)))
        for lv, x, y in issues:
            print("[%s] %s × %s｜区间 %s / %s" % (lv, _fmt(x), _fmt(y), x["interval"], y["interval"]))
        if unparsed:
            print("未解析（字段/区间不全，未参与判定）：" + "、".join("%s:%s" % u for u in unparsed[:20]))
        print("结论：%s" % ("全绿" if not hard else "hard %d 项" % len(hard)
                          + ("（intentional %d 项仅告警）" % len(intent) if intent else "")))
    if a.warn_only:
        return 0
    if hard or (a.strict and intent):
        return 1
    return 0


# ---------- selftest ----------
GOOD = """## 01、样例章（2 条）

#### TC-QP1-01 样例一（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 TESTHLA01（被考核机构=陆潇雷寄件网点一直营(220303)，考核来源=寄件网点，考核机构=陆潇雷寄件分拨中心(220302)，剔除目的分拨=空，产品类型=全部，考核维度=重量，生效区间=执行后第1日至执行后第10日） |
| 操作步骤 | 1. 查看 |
| 预期结果 | 1. 有数据 |
| 判断依据 | 样例（源：域标准 §1） |
| 测试方法 | 场景法 |

#### TC-QP1-02 样例二（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 TESTHLA02（被考核机构=陆潇雷寄件网点一直营(220303)，考核来源=首分拨，考核机构=陆潇雷寄件分拨中心(220302)，剔除目的分拨=空，产品类型=全部，考核维度=重量，生效区间=执行后第5日至执行后第20日） |
| 操作步骤 | 1. 查看 |
| 预期结果 | 1. 有数据 |
| 判断依据 | 样例（源：域标准 §1） |
| 测试方法 | 场景法 |
"""

INTENT = GOOD + """
#### TC-QP1-03 判重样例（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 TESTHLA03（被考核机构=陆潇雷寄件网点一直营(220303)，考核来源=寄件网点，考核机构=陆潇雷寄件分拨中心(220302)，剔除目的分拨=空，产品类型=全部，考核维度=重量，生效区间=执行后第1日至执行后第10日） |
| 操作步骤 | 1. 保存 |
| 预期结果 | 1. 提示重复 |
| 判断依据 | 判重拦截（源：域标准 §三） |
| 测试方法 | 判定表 |
"""


def selftest():
    import tempfile
    ok = True
    tmp = tempfile.mkdtemp(prefix="pks_")
    f1 = os.path.join(tmp, "good.md")
    io.open(f1, "w", encoding="utf-8").write(GOOD)
    issues, unparsed, n = scan_book(f1)
    hard = [x for x in issues if x[0] in ("hard", "name-redefined")]
    good = (len(hard) == 1 and n == 2)
    print("  %s 正常样例：hard=%d（应 1 同五键重叠·异来源不可并存）" % ("✓" if good else "✗", len(hard)))
    ok = ok and good
    f2 = os.path.join(tmp, "intent.md")
    io.open(f2, "w", encoding="utf-8").write(INTENT)
    issues, _u, _n = scan_book(f2)
    hard = [x for x in issues if x[0] in ("hard", "name-redefined")]
    intent = [x for x in issues if x[0] == "intentional"]
    good = (len(hard) == 1 and len(intent) >= 1)
    print("  %s 判重样例：hard=%d intentional>=1（应 1/≥1）" % ("✓" if good else "✗", len(hard)))
    ok = ok and good
    print("[%s] policy_key_scan selftest %s" % ("GREEN" if ok else "RED", "全过" if ok else "有失败项"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
