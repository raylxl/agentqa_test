# -*- coding: utf-8 -*-
"""provenance_index.py — 用例溯源索引（A 方案 v1 2026-12-16）

从每条 TC 的「判断依据（源：…）」抽取来源，生成 TC→需求条款/答疑/交互稿/理解说明/域标准/拍板 索引。
只读；默认写 `_provenance_index.md`。

用法：
  python provenance_index.py --book <成册.md> [--out <索引.md>] [--json]
  python provenance_index.py --selftest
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
SRC_BLOCK = re.compile(r"（源[:：]([^）]*)）")
SRC_BLOCK_HALF = re.compile(r"\(源[:：]([^)]*)\)")


def read(p):
    return io.open(p, encoding="utf-8-sig", errors="replace").read()


def parse_sources(text):
    tokens = []
    for b in SRC_BLOCK.findall(text) + SRC_BLOCK_HALF.findall(text):
        for part in re.split(r"[；;/]", b):
            p = part.strip()
            if p:
                tokens.append(p)
    # 去重保序
    out = []
    for t in tokens:
        if t not in out:
            out.append(t)
    return out


def parse(book):
    text = read(book)
    matches = list(TC_HEAD.finditer(text))
    rows = []
    for i, m in enumerate(matches):
        if m.group(0).startswith("#### ~~"):
            continue
        block = text[m.end():matches[i + 1].start() if i + 1 < len(matches) else len(text)]
        cells = {cm.group(1): cm.group(2) for cm in CELL_RE.finditer(block)}
        basis = cells.get("判断依据", "")
        rows.append({"id": m.group(1), "title": m.group(2), "prio": m.group(3),
                     "line": text[:m.start()].count("\n") + 1, "sources": parse_sources(basis)})
    return rows


def bucket(s):
    if re.search(r"(?:需求\s*v4|v4\s*需求)", s):
        return "需求v4"
    if re.search(r"理解说明", s):
        return "理解说明"
    if re.search(r"Q\d{1,2}\b", s):
        return "答疑"
    if "交互稿" in s:
        return "交互稿"
    if "域标准" in s or "标准" in s or "规范" in s or "红线" in s or "《" in s:
        return "域标准"
    if re.search(r"拍板|CHG-|[STR]\d{1,2}\b|#\d+", s):
        return "拍板/变更"
    return "其他"


def build(rows):
    cols = ["需求v4", "答疑", "交互稿", "理解说明", "域标准", "拍板/变更", "其他"]
    data = []
    for r in rows:
        g = {c: [] for c in cols}
        for s in r["sources"]:
            g[bucket(s)].append(s)
        data.append({**r, "groups": {c: "；".join(g[c]) for c in cols}})
    return data, cols


def render(data, cols):
    lines = ["# 用例溯源索引", "",
             "> 由 `provenance_index.py` 从每条 TC 的「判断依据（源：…）」生成；只读。", "",
             "| TC | 标题 | P | " + " | ".join(cols) + " |",
             "| --- | --- | --- | " + " | ".join(["---"] * len(cols)) + " |"]
    for r in data:
        cells = [r["id"], r["title"].replace("|", "\\|"), r["prio"]] + [r["groups"][c].replace("|", "\\|") for c in cols]
        lines.append("| " + " | ".join(cells) + " |")
    return "\n".join(lines)


def selftest():
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "book.md")
        io.open(p, "w", encoding="utf-8", newline="\n").write("""# T

#### TC-A-01 标题（P0）

| 列 | 内容 |
| --- | --- |
| 判断依据 | 规则（源：需求 v4 §3.2；答疑 Q10；交互稿 §2；理解说明 v15 §15.11；域标准 §5.4） |
""")
        rows = parse(p)
        data, cols = build(rows)
        assert data[0]["groups"]["需求v4"] == "需求 v4 §3.2", data
        assert data[0]["groups"]["答疑"] == "答疑 Q10", data
        print("[SELFTEST] OK tc=%d" % len(data))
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
    data, cols = build(parse(a.book))
    out = a.out or os.path.join(os.path.dirname(os.path.abspath(a.book)), "_provenance_index.md")
    io.open(out, "w", encoding="utf-8", newline="\n").write(render(data, cols) + "\n")
    if a.json:
        print(json.dumps({"total": len(data), "cols": cols, "rows": data}, ensure_ascii=False, indent=1))
    else:
        print("[OK] %s（TC=%d）" % (out, len(data)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
