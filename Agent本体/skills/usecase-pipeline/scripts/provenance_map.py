# -*- coding: utf-8 -*-
"""provenance_map.py — 旧版本→当前正本章节映射模板（P2 v1 2026-12-16）

从用例判断依据抽取 `理解说明 vN §x`，按旧版本/旧章节分组；用旧来源片段与当前正本
标题做关键词候选，生成 `_provenance_map.template.json` + `_provenance_map.review.md`。
**只生成模板，不自动改**；confirmed=false，需人工确认后才可交 provenance_normalize --map。

用法：
  python provenance_map.py --book <成册.md> --understanding <理解说明.md> \
      [--out-template <json>] [--out-review <md>] [--json]
  python provenance_map.py --selftest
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
OLD = re.compile(r"理解说明\s*v?(\d+)\s*(?:§\s*)?([^\s；;]+)")
HEAD = re.compile(r"^#{1,6}\s*(?:§\s*)?(\d+(?:\.\d+)*)\s+(.+)$")


def read(p):
    return io.open(p, encoding="utf-8-sig", errors="replace").read()


def tokens(text):
    return {text[i:i + 2] for i in range(len(text) - 1) if re.match(r"[\u4e00-\u9fa5]", text[i:i + 2])}


def clean_section(raw):
    s = raw.strip().lstrip("§")
    m = re.match(r"([#]?\d+(?:\.\d+)*)", s)
    if m:
        return m.group(1)
    if s[:1] in "一二三四五六七八九十":
        return s[:1]
    return s.strip("）)，、/").strip()


def collect(book):
    text = read(book)
    matches = list(TC_HEAD.finditer(text))
    groups = {}
    for i, m in enumerate(matches):
        if m.group(0).startswith("#### ~~"):
            continue
        block = text[m.end():matches[i + 1].start() if i + 1 < len(matches) else len(text)]
        cells = {cm.group(1): cm.group(2) for cm in CELL_RE.finditer(block)}
        basis = cells.get("判断依据", "")
        for mm in OLD.finditer(basis):
            ver, sec = mm.group(1), clean_section(mm.group(2))
            groups.setdefault((ver, sec), []).append({
                "tc": m.group(1), "title": m.group(2),
                "snippet": basis[max(0, mm.start() - 30):mm.end() + 30],
            })
    return groups


def headings(path):
    out = {}
    if path and os.path.isfile(path):
        for line in read(path).splitlines():
            m = HEAD.match(line)
            if m:
                out[m.group(1)] = m.group(2).strip()
    return out


def candidates(snippets, heads):
    base = tokens(" ".join(snippets))
    scored = []
    for sec, title in heads.items():
        t = tokens(title)
        if not t:
            continue
        score = len(base & t) / max(1, len(t))
        if score > 0:
            scored.append((round(score, 3), sec, title))
    scored.sort(reverse=True)
    return [{"section": "v15 §" + s, "title": t, "score": sc} for sc, s, t in scored[:3]]


def build(book, understanding):
    groups = collect(book)
    heads = headings(understanding)
    cur = ""
    if understanding and os.path.isfile(understanding):
        cm = re.search(r"当前版本：\s*v?(\d+)", read(understanding))
        cur = cm.group(1) if cm else ""
    template = {"confirmed": False, "target_version": "v15", "map": {}, "candidates": {}, "notes": "人工确认后把 confirmed 改 true；不确认不得 --write"}
    review = []
    for (ver, sec), items in sorted(groups.items(), key=lambda x: (x[0][0], x[0][1])):
        if cur and ver == cur:
            continue
        cands = candidates([x["snippet"] for x in items], heads)
        template["candidates"]["v%s §%s" % (ver, sec)] = cands
        # 同号章节存在时预填（仍需确认）
        if sec in heads:
            template["map"].setdefault(ver, {})[sec] = "v15 §" + sec
        review.append({"version": "v" + ver, "section": sec, "count": len(items),
                       "tcs": [x["tc"] for x in items][:10], "snippets": [x["snippet"] for x in items[:2]],
                       "candidates": cands, "prefill": sec in heads})
    return template, review


def render(review):
    lines = ["# 旧版本→v15 章节映射审阅", "",
             "> 只生成候选，不自动改；confirmed=false。确认后改 template 的 confirmed=true 再交 normalizer --map。", "",
             "| 旧版本 | 旧章节 | TC 数 | 同号预填 | 候选（v15） | 原文片段 |",
             "| --- | --- | ---: | --- | --- | --- |"]
    for r in review:
        cands = "；".join("%s（%.2f）" % (c["section"], c["score"]) for c in r["candidates"]) or "无"
        lines.append("| %s | %s | %d | %s | %s | %s |" % (
            r["version"], r["section"], r["count"], "是" if r["prefill"] else "否", cands,
            (r["snippets"][0] if r["snippets"] else "").replace("|", "\\|")[:160]))
    return "\n".join(lines)


def selftest():
    with tempfile.TemporaryDirectory() as td:
        book = os.path.join(td, "book.md")
        und = os.path.join(td, "und.md")
        io.open(book, "w", encoding="utf-8", newline="\n").write("""# T

#### TC-A-01 标题（P0）

| 列 | 内容 |
| --- | --- |
| 判断依据 | 面单费模板导入（源：理解说明 v2 §3.2） |
| 测试方法 | 场景法 |
""")
        io.open(und, "w", encoding="utf-8", newline="\n").write("# U\n\n### 15.13 双模板导入与整批校验\n\n### 3.2 字段与交互\n")
        template, review = build(book, und)
        assert template["confirmed"] is False, template
        assert "3.2" in template["map"]["2"], template
        assert review[0]["candidates"], review
        print("[SELFTEST] OK groups=%d" % len(review))
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--understanding")
    ap.add_argument("--out-template")
    ap.add_argument("--out-review")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.book or not os.path.isfile(a.book):
        ap.error("--book 必填")
    template, review = build(a.book, a.understanding)
    ot = a.out_template or os.path.join(os.path.dirname(os.path.abspath(a.book)), "_provenance_map.template.json")
    om = a.out_review or os.path.join(os.path.dirname(os.path.abspath(a.book)), "_provenance_map.review.md")
    io.open(ot, "w", encoding="utf-8", newline="\n").write(json.dumps(template, ensure_ascii=False, indent=1) + "\n")
    io.open(om, "w", encoding="utf-8", newline="\n").write(render(review) + "\n")
    if a.json:
        print(json.dumps({"template": template, "review": review}, ensure_ascii=False, indent=1))
    else:
        print("[OK] %s / %s（旧版本组=%d，同号预填=%d）" % (
            ot, om, len(review), sum(1 for r in review if r["prefill"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
