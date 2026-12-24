# -*- coding: utf-8 -*-
"""coverage_parity.py — 覆盖等价门（2026-12-16 立）

背景：12.24 优化后复跑 461 条机械全绿，但比已签发 477 条少 16 条（9 条 P1）——
轮3“零新发现”只证明册内没再发现，不证明覆盖没少。本脚本把“与上一版已签发册
逐 TC/逐测试点对比”做成硬门：P0/P1 缺失、降级、同名断言变更、需求规则覆盖缺口，
未书面批准即非零退出。

用法：
  python coverage_parity.py --baseline-book <上一版已签发册> --new-book <本轮册> \
      [--approved <approved.json>] [--out-json <path>] [--out-md <path>] [--warn-only] [--json]
  python coverage_parity.py --selftest

approved.json：
  {"missing":["TC-..."],"changed":["TC-..."],"downgraded":["TC-..."],"rule_gaps":["Q11"]}
  只放用户书面批准的条目；脚本把批准项移出硬性并单独列出。

退出码：0=覆盖等价（或仅有已批准项）；1=存在未批准 P0/P1 缺口/降级/变更；2=输入错误。
"""
import argparse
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
RULE_Q = re.compile(r"\bQ(\d{1,2})\b")
# 2026-12-16 版本号/金额不是需求条款：v3.1、金额=3.5元、15.1万 全排除
RULE_SEC = re.compile(r"(?<![0-9vV])3\.(\d)(?![0-9.元万%件])")
RULE_15 = re.compile(r"(?<![0-9vV])15\.(\d{1,2})(?![0-9.元万%件])")
# --required-tags 区间写法：Q1~Q18 / 3.1~3.9
TAG_RANGE_Q = re.compile(r"([Qq])(\d+)\s*~\s*[Qq]?(\d+)")
TAG_RANGE_SEC = re.compile(r"(\d+)\.(\d+)\s*~\s*(?:(\d+)\.)?(\d+)")
ANNOT = re.compile(r"〔[^〕]*〕")
PRIO_RANK = {"P0": 0, "P1": 1, "P2": 2, "P3": 3}


def read(path):
    return io.open(path, encoding="utf-8-sig", errors="replace").read()


def norm_text(s):
    s = ANNOT.sub("", s or "")
    s = re.sub(r"\s+", "", s)
    s = s.replace("　", "")
    return s


def parse_book(path):
    text = read(path)
    matches = list(TC_HEAD.finditer(text))
    tcs = {}
    for i, m in enumerate(matches):
        if m.group(0).startswith("#### ~~"):
            continue
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        block = text[start:end]
        cells = {cm.group(1): cm.group(2) for cm in CELL_RE.finditer(block)}
        tc = m.group(1)
        title = m.group(2).strip()
        prio = m.group(3)
        expected = cells.get("预期结果", "")
        basis = cells.get("判断依据", "")
        tags = set()
        for mm in RULE_Q.finditer(basis + " " + title + " " + expected):
            tags.add("Q" + mm.group(1))
        for mm in RULE_SEC.finditer(basis + " " + title + " " + expected):
            tags.add("3." + mm.group(1))
        for mm in RULE_15.finditer(basis + " " + title + " " + expected):
            tags.add("15." + mm.group(1))
        if tc in tcs:
            # 2026-12-16 重复编号不能被静默折叠（后者覆盖前者=漏一条）
            print("[WARN] 重复 TC 编号 %s（后者覆盖前者）" % tc, file=sys.stderr)
        tcs[tc] = {
            "id": tc,
            "title": title,
            "prio": prio,
            "expected": expected,
            "basis": basis,
            "tags": tags,
            "title_norm": norm_text(title),
            "expected_norm": norm_text(expected),
        }
    return tcs


APPROVED_KEYS = ("missing", "changed", "downgraded", "rule_gaps", "required_gaps")


def load_approved(path):
    """读批准清单。给了但不存在→告警后按无批准；格式非法→抛 ValueError（调用方转 rc=2）。"""
    empty = {k: [] for k in APPROVED_KEYS}
    if not path:
        return empty
    if not os.path.isfile(path):
        print("[WARN] --approved 不存在，按无批准处理：%s" % path, file=sys.stderr)
        return empty
    try:
        d = json.load(io.open(path, encoding="utf-8-sig"))
    except (json.JSONDecodeError, OSError) as e:
        raise ValueError("JSON 解析失败：%s" % e)
    if not isinstance(d, dict):
        raise ValueError('顶层必须是对象（如 {"missing":["TC-A-01"]}），实测 %s' % type(d).__name__)
    out = {}
    for k in APPROVED_KEYS:
        v = d.get(k) or []
        if isinstance(v, str):
            v = [v]
        elif not isinstance(v, list):
            raise ValueError("字段 %s 必须是字符串或数组，实测 %s" % (k, type(v).__name__))
        out[k] = [str(x) for x in v]
    return out


def expand_required_tags(s):
    """展开 --required-tags 的区间写法（Q1~Q18、3.1~3.9），再按逗号/空白切分。"""
    def repl_q(m):
        lo, hi = sorted((int(m.group(2)), int(m.group(3))))
        return " " + " ".join("Q%d" % i for i in range(lo, hi + 1)) + " "

    def repl_sec(m):
        major = m.group(1)
        if m.group(3) and m.group(3) != major:
            return m.group(0)  # 跨大节区间（如 3.1~4.2）不展开，保留原文
        lo, hi = sorted((int(m.group(2)), int(m.group(4))))
        return " " + " ".join("%s.%d" % (major, i) for i in range(lo, hi + 1)) + " "

    s = TAG_RANGE_Q.sub(repl_q, s or "")
    s = TAG_RANGE_SEC.sub(repl_sec, s)
    return [x for x in re.split(r"[,，;；\s]+", s) if x]


def extract_required_tags(text):
    tags = []
    for m in RULE_Q.finditer(text):
        tags.append("Q" + m.group(1))
    for m in RULE_SEC.finditer(text):
        tags.append("3." + m.group(1))
    for m in RULE_15.finditer(text):
        tags.append("15." + m.group(1))
    return list(dict.fromkeys(tags))


def compare(base, new, required_tags=None):
    base_ids, new_ids = set(base), set(new)
    missing = sorted(base_ids - new_ids)
    added = sorted(new_ids - base_ids)
    common = sorted(base_ids & new_ids)
    changed = []
    title_changed = []
    downgraded = []
    for tc in common:
        b, n = base[tc], new[tc]
        if b["expected_norm"] != n["expected_norm"]:
            changed.append(tc)
        if b["title_norm"] != n["title_norm"]:
            title_changed.append(tc)
        if PRIO_RANK.get(n["prio"], 9) > PRIO_RANK.get(b["prio"], 9):
            downgraded.append(tc)
    # 规则覆盖：基线有该 tag、新册无任何 TC 带该 tag
    base_tags = {}
    for tc in base.values():
        for tag in tc["tags"]:
            base_tags.setdefault(tag, set()).add(tc["id"])
    new_tags = set()
    for tc in new.values():
        new_tags |= tc["tags"]
    rule_gaps = sorted([tag for tag in base_tags if tag not in new_tags])
    required_gaps = sorted([tag for tag in (required_tags or []) if tag not in new_tags])
    return {
        "missing": missing,
        "added": added,
        "changed": changed,
        "title_changed": title_changed,
        "downgraded": downgraded,
        "rule_gaps": rule_gaps,
        "required_gaps": required_gaps,
        "base_tags": base_tags,
    }


def classify(base, new, cmp, approved):
    hard, warn, approved_items = [], [], []
    app = {k: set(v) for k, v in approved.items()}

    def add(kind, tc, msg, sev="hard"):
        item = {"kind": kind, "tc": tc, "msg": msg, "prio": base.get(tc, {}).get("prio") or new.get(tc, {}).get("prio") or ""}
        if kind in app and tc in app[kind]:
            approved_items.append(item)
        elif sev == "hard":
            hard.append(item)
        else:
            warn.append(item)

    for tc in cmp["missing"]:
        p = base[tc]["prio"]
        add("missing", tc, "基线 TC 缺失（%s）：%s" % (p, base[tc]["title"]), "hard" if p in ("P0", "P1") else "warn")
    for tc in cmp["downgraded"]:
        add("downgraded", tc, "优先级降级：%s → %s（%s）" % (base[tc]["prio"], new[tc]["prio"], base[tc]["title"]))
    for tc in cmp["changed"]:
        p = base[tc]["prio"]
        before = re.sub(r"\s+", " ", base[tc]["expected"])[:100]
        after = re.sub(r"\s+", " ", new[tc]["expected"])[:100]
        add("changed", tc, "同名 TC 预期断言变更（%s）：%s → %s；前：%s；后：%s" % (p, base[tc]["title"], new[tc]["title"], before, after), "hard" if p in ("P0", "P1") else "warn")
    for tc in cmp.get("title_changed", []):
        p = base[tc]["prio"]
        warn.append({"kind": "title_changed", "tc": tc, "msg": "同名 TC 标题措辞变更（%s）：%s → %s" % (p, base[tc]["title"], new[tc]["title"]), "prio": p})
    for tag in cmp["rule_gaps"]:
        add("rule_gaps", tag, "需求规则覆盖缺失：基线有 %s，新册无 TC 带该规则标签" % tag)
    for tag in cmp.get("required_gaps", []):
        add("required_gaps", tag, "需求条款未落位：新册无 TC 带 %s 标签（Q1~Q18/3.1~3.9 每项至少 1 条）" % tag)
    for tc in cmp["added"]:
        warn.append({"kind": "added", "tc": tc, "msg": "新册新增 TC（%s）：%s" % (new[tc]["prio"], new[tc]["title"]), "prio": new[tc]["prio"]})
    return hard, warn, approved_items


def render_md(result):
    b, n = result["baseline"], result["new"]
    lines = ["# 覆盖等价门报告", "",
             "> 与上一版已签发册逐 TC/逐测试点对比；P0/P1 缺失、降级、同名断言变更、规则覆盖缺口未批准即硬性。", "",
             "| 项 | 基线 | 本轮 |", "| --- | ---: | ---: |",
             "| 总条数 | %d | %d |" % (b["total"], n["total"]),
             "| P0/P1/P2/P3 | %s/%s/%s/%s | %s/%s/%s/%s |" % (b["p0"], b["p1"], b["p2"], b["p3"], n["p0"], n["p1"], n["p2"], n["p3"]),
             "| 缺失 | — | %d |" % len(result["missing"]),
             "| 新增 | %d | — |" % len(result["added"]),
             "| 预期断言变更 | — | %d |" % len(result["changed"]),
             "| 标题措辞变更 | — | %d |" % len(result.get("title_changed", [])),
             "| 降级 | — | %d |" % len(result["downgraded"]),
             "| 基线规则缺口 | — | %d |" % len(result["rule_gaps"]),
             "| 需求条款缺口 | — | %d |" % len(result.get("required_gaps", [])), ""]
    for label, key in (("硬性（未批准）", "hard"), ("已批准", "approved"), ("提醒", "warn")):
        items = result.get(key) or []
        lines += ["## %s（%d）" % (label, len(items)), ""]
        if not items:
            lines += ["无", ""]
            continue
        lines += ["| # | 类型 | TC | 优先级 | 一句话 |", "| ---: | --- | --- | --- | --- |"]
        for i, it in enumerate(items, 1):
            lines.append("| %d | %s | %s | %s | %s |" % (i, it.get("kind", ""), it.get("tc", ""), it.get("prio", ""), str(it.get("msg", "")).replace("|", "\\|")))
        lines.append("")
    return "\n".join(lines)


def scan(base_path, new_path, approved_path=None, required_tags=None):
    base, new = parse_book(base_path), parse_book(new_path)
    cmp = compare(base, new, required_tags)
    approved = load_approved(approved_path)
    hard, warn, approved_items = classify(base, new, cmp, approved)
    b = {"total": len(base), "p0": sum(1 for t in base.values() if t["prio"] == "P0"),
         "p1": sum(1 for t in base.values() if t["prio"] == "P1"),
         "p2": sum(1 for t in base.values() if t["prio"] == "P2"),
         "p3": sum(1 for t in base.values() if t["prio"] == "P3")}
    n = {"total": len(new), "p0": sum(1 for t in new.values() if t["prio"] == "P0"),
         "p1": sum(1 for t in new.values() if t["prio"] == "P1"),
         "p2": sum(1 for t in new.values() if t["prio"] == "P2"),
         "p3": sum(1 for t in new.values() if t["prio"] == "P3")}
    return {
        "ok": not hard,
        "baseline": b, "new": n,
        "missing": cmp["missing"], "added": cmp["added"], "changed": cmp["changed"], "title_changed": cmp.get("title_changed", []),
        "downgraded": cmp["downgraded"], "rule_gaps": cmp["rule_gaps"], "required_gaps": cmp.get("required_gaps", []),
        "hard": hard, "warn": warn, "approved": approved_items,
    }


def selftest():
    with tempfile.TemporaryDirectory() as td:
        def write(name, text):
            p = os.path.join(td, name)
            io.open(p, "w", encoding="utf-8", newline="\n").write(text)
            return p

        base = write("base.md", """## 一、测试（3 条）

#### TC-A-01 标题一（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. x |
| 操作步骤 | 1. y |
| 预期结果 | 1. 金额=1.00 |
| 判断依据 | （源：v4 3.1 / Q1） |
| 测试方法 | 场景法 |

#### TC-A-02 标题二（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. x |
| 操作步骤 | 1. y |
| 预期结果 | 1. 展示空 |
| 判断依据 | （源：v4 3.2 / Q2） |
| 测试方法 | 场景法 |

#### TC-A-03 标题三（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. x |
| 操作步骤 | 1. y |
| 预期结果 | 1. 金额=3.00 |
| 判断依据 | （源：v4 3.3） |
| 测试方法 | 场景法 |
""")
        new = write("new.md", """## 一、测试（2 条）

#### TC-A-01 标题一（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. x |
| 操作步骤 | 1. y |
| 预期结果 | 1. 金额=1.00 |
| 判断依据 | （源：v4 3.1 / Q1） |
| 测试方法 | 场景法 |

#### TC-A-03 标题三（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. x |
| 操作步骤 | 1. y |
| 预期结果 | 1. 金额=4.00 |
| 判断依据 | （源：v4 3.3） |
| 测试方法 | 场景法 |
""")
        r = scan(base, new, required_tags=["Q1", "Q2"])
        kinds = {h["kind"] for h in r["hard"]}
        assert "missing" in kinds and "changed" in kinds and "rule_gaps" in kinds, kinds
        # 批准后应绿
        app = write("approved.json", json.dumps({"missing": ["TC-A-02"], "changed": ["TC-A-03"], "rule_gaps": ["Q2", "3.2"], "required_gaps": ["Q2"]}, ensure_ascii=False))
        r2 = scan(base, new, app, required_tags=["Q1", "Q2"])
        assert r2["ok"], r2["hard"]
        print("[SELFTEST] OK hard=%d approved=%d" % (len(r["hard"]), len(r2["approved"])))
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline-book")
    ap.add_argument("--new-book")
    ap.add_argument("--approved")
    ap.add_argument("--required-tags", help="逗号分隔的需求标签，如 Q1,Q2,3.1；支持区间 Q1~Q18 / 3.1~3.9")
    ap.add_argument("--requirement", help="需求原文/理解说明；自动抽取 Q1~Q18/3.x 作为 required tags")
    ap.add_argument("--out-json")
    ap.add_argument("--out-md")
    ap.add_argument("--warn-only", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.baseline_book or not a.new_book:
        ap.error("--baseline-book/--new-book 必填（或 --selftest）")
    if not os.path.isfile(a.baseline_book) or not os.path.isfile(a.new_book):
        print("[ERROR] 基线/本轮册不存在")
        return 2
    required = []
    if a.required_tags:
        required += expand_required_tags(a.required_tags)
    if a.requirement and os.path.isfile(a.requirement):
        required += extract_required_tags(read(a.requirement))
    required = list(dict.fromkeys(required))
    try:
        result = scan(a.baseline_book, a.new_book, a.approved, required)
    except ValueError as e:
        # 2026-12-16 输入错误不能混成「覆盖缺口」：rc=2，不抛栈
        print("[ERROR] approved JSON 非法：%s" % e)
        return 2
    # 2026-12-16 堵 fail-open：基线册解析到 0 条 TC 时 missing=[]/hard=[] 会假绿（空册/编码异常/编号风格不匹配）
    if result["baseline"]["total"] == 0:
        print("[ERROR] 基线册解析到 0 条 TC——覆盖等价门无法比对（检查标题格式：#### TC-xxx 标题（P0）与编码）")
        return 2
    for p in (a.out_json, a.out_md):
        if p:
            os.makedirs(os.path.dirname(os.path.abspath(p)), exist_ok=True)
    if a.out_json:
        io.open(a.out_json, "w", encoding="utf-8", newline="\n").write(json.dumps(result, ensure_ascii=False, indent=1) + "\n")
    if a.out_md:
        io.open(a.out_md, "w", encoding="utf-8", newline="\n").write(render_md(result) + "\n")
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=1))
    else:
        print("=== 覆盖等价门 ===")
        print("基线=%d 本轮=%d 缺失=%d 新增=%d 变更=%d 降级=%d 基线规则缺口=%d 需求条款缺口=%d 硬性=%d 已批准=%d" % (
            result["baseline"]["total"], result["new"]["total"], len(result["missing"]), len(result["added"]),
            len(result["changed"]), len(result["downgraded"]), len(result["rule_gaps"]), len(result.get("required_gaps", [])),
            len(result["hard"]), len(result["approved"])))
        for it in result["hard"][:20]:
            print("[HARD] %s %s %s %s" % (it["kind"], it["tc"], it["prio"], it["msg"][:160]))
        print("结论：%s" % ("覆盖等价" if result["ok"] else "需修 %d 项（未批准）" % len(result["hard"])))
    return 0 if result["ok"] or a.warn_only else 1


if __name__ == "__main__":
    sys.exit(main())
