# -*- coding: utf-8 -*-
"""provenance_migrate.py — 溯源旧版本迁移台账（A 方案 v1 2026-12-16）

从每条 TC 的判断依据里抽取 `理解说明 vN §x`，把 N != 当前正本的旧引用列成迁移台账：
  旧版本 | 旧章节 | 命中 TC 数 | TC 列表 | 原文片段
不自动改章节号（v2/v13→v15 的章节映射必须人工确认）；只生成台账，供 A/用户逐条判。

用法：
  python provenance_migrate.py --book <成册.md> [--out <台账.md>] [--json]
  python provenance_migrate.py --selftest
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
UND = re.compile(r"理解说明\s*v?(\d+)\s*(?:§\s*)?([^\s；;]+)")


def read(p):
    return io.open(p, encoding="utf-8-sig", errors="replace").read()


def current_version(text):
    m = re.search(r"理解说明\s*v(\d+)", text)
    return m.group(1) if m else ""


def collect(text):
    matches = list(TC_HEAD.finditer(text))
    rows = []
    for i, m in enumerate(matches):
        if m.group(0).startswith("#### ~~"):
            continue
        block = text[m.end():matches[i + 1].start() if i + 1 < len(matches) else len(text)]
        cells = {cm.group(1): cm.group(2) for cm in CELL_RE.finditer(block)}
        basis = cells.get("判断依据", "")
        for mm in UND.finditer(basis):
            rows.append({"tc": m.group(1), "title": m.group(2), "ver": mm.group(1), "sec": mm.group(2),
                         "snippet": basis[max(0, mm.start() - 40):mm.end() + 40]})
    return rows


def build(rows, cur):
    groups = {}
    for r in rows:
        if cur and r["ver"] == cur:
            continue
        groups.setdefault((r["ver"], r["sec"]), []).append(r)
    out = []
    for (ver, sec), items in sorted(groups.items(), key=lambda x: (x[0][0], x[0][1])):
        out.append({"version": "v" + ver, "section": sec, "count": len(items),
                    "tcs": [x["tc"] for x in items], "snippets": [x["snippet"] for x in items[:3]]})
    return out


def render(data, cur):
    lines = ["# 溯源旧版本迁移台账", "",
             "> 当前正本：理解说明 v%s；下表为旧版本引用，需人工确认章节映射后回写。" % (cur or "?"), "",
             "| 旧版本 | 旧章节 | 命中 TC 数 | TC 列表 | 原文片段 |",
             "| --- | --- | ---: | --- | --- |"]
    for g in data:
        lines.append("| %s | %s | %d | %s | %s |" % (
            g["version"], g["section"], g["count"], "、".join(g["tcs"][:12]) + ("…" if len(g["tcs"]) > 12 else ""),
            (g["snippets"][0] if g["snippets"] else "").replace("|", "\\|")[:160]))
    return "\n".join(lines)


def selftest():
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "book.md")
        io.open(p, "w", encoding="utf-8", newline="\n").write("""# T

> 理解说明 v15

#### TC-A-01 旧引用（P0）

| 列 | 内容 |
| --- | --- |
| 判断依据 | 规则（源：理解说明 v2 §3.2；理解说明 v15 §15.11） |
| 测试方法 | 场景法 |
""")
        text = read(p)
        cur = current_version(text)
        data = build(collect(text), cur)
        assert cur == "15", cur
        assert len(data) == 1 and data[0]["version"] == "v2", data
        print("[SELFTEST] OK groups=%d" % len(data))
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--out")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.book or not os.path.isfile(a.book):
        ap.error("--book 必填")
    text = read(a.book)
    cur = current_version(text)
    data = build(collect(text), cur)
    out = a.out or os.path.join(os.path.dirname(os.path.abspath(a.book)), "_provenance_migration.md")
    io.open(out, "w", encoding="utf-8", newline="\n").write(render(data, cur) + "\n")
    if a.json:
        print(json.dumps({"current": "v" + cur if cur else "", "groups": data}, ensure_ascii=False, indent=1))
    else:
        print("[OK] %s（旧版本组=%d）" % (out, len(data)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
