# -*- coding: utf-8 -*-
"""book_index.py — 用例册评审索引生成器（v1 2026-12-15）

目的：给独立质疑 A/B 检查员一份"导航索引"，减少反复翻 1900 行的时间与 token；
索引只做定位，不替代全文覆盖（A/B 仍须按口径读全文/抽读）。

产物（Markdown 或 --json）：
  1) 章统计：章｜条数｜P0/P1/P2/P3
  2) TC 索引：TC｜优先级｜章｜标题｜前置关键（政策名/机构码/区间）｜依据源｜行号
  3) 政策造数索引：政策名｜出现 TC（去重）
  4) 风险/治理不在此册（看治理 JSON）；索引不写回用例册。

用法：
  python book_index.py --book <成册.md> [--out <索引.md>] [--json] [--selftest]
退出码：0=成功；2=输入错误。
"""
import argparse
import datetime as _dt
import io
import json
import os
import re
import sys

TC_RE = re.compile(r"(?m)^####\s+(TC-[A-Za-z0-9-]+)\s+(.*?)\s*（(P[0-3])）(?:~~)?(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$")
CH_RE = re.compile(r"(?m)^##\s+(\d{2})、(.*?)（(\d+)\s*条）\s*$")
SEC_RE = re.compile(r"(?m)^###\s+(\d{2}\.\d+)\s+(.*?)（(\d+)\s*条）\s*$")
CELL_RE = re.compile(r"(?m)^\|\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*\|\s*(.*?)\s*\|\s*$")
POLICY_RE = re.compile(r"(TESTHL[-A-Z0-9]+)")
SRC_RE = re.compile(r"（源：([^）]{0,80})）")


def parse(book_path):
    text = io.open(book_path, encoding="utf-8-sig", errors="replace").read()
    chapters = [(m.start(), m.group(1), m.group(2)) for m in CH_RE.finditer(text)]
    ch_of = {}
    for pos, no, _name in chapters:
        ch_of[pos] = no
    rows = []
    for m in TC_RE.finditer(text):
        start = m.end()
        nxt = TC_RE.search(text, start)
        block = text[start:nxt.start() if nxt else len(text)]
        cells = dict(CELL_RE.findall(block))
        pre = cells.get("前置条件", "")
        basis = cells.get("判断依据", "")
        # 所属章
        ch = "??"
        for pos, no, _name in chapters:
            if pos < m.start():
                ch = no
        policies = sorted(set(POLICY_RE.findall(pre)))
        owner = re.search(r"被考核机构[^。；\n]{0,40}?(\d{5,7})", pre)
        interval = re.search(r"(生效区间|生效日期)[^。；\n]{0,60}", pre)
        src = SRC_RE.search(basis)
        rows.append({
            "tc": m.group(1), "prio": m.group(3), "title": m.group(2), "ch": ch,
            "line": text[:m.start()].count("\n") + 1,
            "policies": policies,
            "owner": owner.group(1) if owner else "",
            "interval": interval.group(0)[:60] if interval else "",
            "src": src.group(1)[:60] if src else "",
        })
    return text, rows


def build(book_path):
    text, rows = parse(book_path)
    total = len(rows)
    prio = {p: sum(1 for r in rows if r["prio"] == p) for p in ("P0", "P1", "P2", "P3")}
    chs = {}
    for r in rows:
        chs.setdefault(r["ch"], []).append(r)
    pol = {}
    for r in rows:
        for p in r["policies"]:
            pol.setdefault(p, []).append(r["tc"])
    lines = []
    lines.append("# 用例册评审索引 — %s" % os.path.basename(book_path))
    lines.append("")
    lines.append("> 生成：%s｜总计 **%d 条**（P0 %d/P1 %d/P2 %d/P3 %d）｜%d 章"
                 % (_dt.datetime.now().strftime("%Y-%m-%d %H:%M"),
                    total, prio["P0"], prio["P1"], prio["P2"], prio["P3"], len(chs)))
    lines.append("> 用途：给独立质疑 A/B 导航定位；**索引不替代全文覆盖**，检查员仍须按口径读全文/抽读。")
    lines.append("")
    lines.append("## 一、章统计")
    lines.append("| 章 | 条数 | P0 | P1 | P2 | P3 |")
    lines.append("| --- | ---: | ---: | ---: | ---: | ---: |")
    for ch in sorted(chs):
        rs = chs[ch]
        c = {p: sum(1 for r in rs if r["prio"] == p) for p in ("P0", "P1", "P2", "P3")}
        lines.append("| %s | %d | %d | %d | %d | %d |" % (ch, len(rs), c["P0"], c["P1"], c["P2"], c["P3"]))
    lines.append("")
    lines.append("## 二、TC 索引")
    lines.append("| TC | 优先级 | 章 | 标题 | 前置关键（政策/机构/区间） | 依据源 | 行号 |")
    lines.append("| --- | --- | --- | --- | --- | --- | ---: |")
    for r in rows:
        key = "；".join(filter(None, [
            "/".join(r["policies"])[:80],
            ("机构 " + r["owner"]) if r["owner"] else "",
            r["interval"],
        ]))[:140]
        lines.append("| %s | %s | %s | %s | %s | %s | %d |"
                     % (r["tc"], r["prio"], r["ch"], r["title"][:40], key, r["src"][:50], r["line"]))
    lines.append("")
    lines.append("## 三、政策造数索引")
    lines.append("| 政策 | 出现 TC（去重） |")
    lines.append("| --- | --- |")
    for p in sorted(pol):
        lines.append("| %s | %s |" % (p, "、".join(sorted(set(pol[p])))))
    return "\n".join(lines) + "\n", {"total": total, "prio": prio, "chapters": len(chs),
                                     "policies": {k: sorted(set(v)) for k, v in pol.items()}, "rows": rows}


def selftest():
    import tempfile
    book = """# 样例册

## 01、样例章（2 条）

### 01.1 样例节（2 条）

#### TC-QP1-01 样例一（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 TESTHLA01（被考核机构=陆潇雷寄件网点一直营(220303)，生效区间=执行后第1日至第10日） |
| 操作步骤 | 1. 查看 |
| 预期结果 | 1. 有数据 |
| 判断依据 | 样例（源：域标准 §1.4） |
| 测试方法 | 场景法 |

#### TC-QP1-02 样例二（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 TESTHLA02（被考核机构=陆潇雷寄件网点一直营(220303)，生效区间=执行后第5日至第20日） |
| 操作步骤 | 1. 查看 |
| 预期结果 | 1. 有数据 |
| 判断依据 | 样例（源：理解说明 §4.2） |
| 测试方法 | 场景法 |
"""
    tmp = tempfile.mkdtemp(prefix="bki_")
    p = os.path.join(tmp, "b.md")
    io.open(p, "w", encoding="utf-8").write(book)
    md, data = build(p)
    ok = (data["total"] == 2 and data["prio"]["P0"] == 1 and data["prio"]["P1"] == 1
          and "TC-QP1-01" in md and "TESTHLA01" in data["policies"])
    print("  %s 样例：total=%d（应2）P0/P1=%d/%d（应1/1）政策=%d（应2）"
          % ("✓" if ok else "✗", data["total"], data["prio"]["P0"], data["prio"]["P1"], len(data["policies"])))
    print("[%s] book_index selftest %s" % ("GREEN" if ok else "RED", "全过" if ok else "有失败项"))
    return 0 if ok else 1


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--out")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.book or not os.path.isfile(a.book):
        print("[ERROR] --book 不存在")
        return 2
    md, data = build(a.book)
    if a.json:
        print(json.dumps({k: v for k, v in data.items() if k != "rows"}, ensure_ascii=False, indent=1))
    else:
        print(md)
    if a.out:
        io.open(a.out, "w", encoding="utf-8", newline="").write(md)
        print("[OK] 索引已写 %s" % a.out, file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
