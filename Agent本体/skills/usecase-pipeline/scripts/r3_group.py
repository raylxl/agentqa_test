# -*- coding: utf-8 -*-
"""r3_group.py — R3 重复测点相似度分组（v1 2026-12-15）

目的：R3_scan 只给"命中条"，人工还要逐对判断是否真重复；本脚本把同章 TC 按标题相似度
聚类成"疑似重复组"，直接给质疑/修复方看组，减少重复辨识时间。

判定：同章内两两标题相似度 ≥ --threshold（默认 0.72，去标点/编号后比较）；
可叠加 --basis 附带判断依据前 60 字相似度（≥0.85 才并组）。只报不改，不判违规。

用法：
  python r3_group.py --book <成册.md> [--threshold 0.72] [--basis] [--json] [--selftest]
退出码：0=跑完（有组/无组都 0）；2=输入错误。
"""
import argparse
import difflib
import io
import json
import os
import re
import sys

TC_RE = re.compile(r"(?m)^####\s+(TC-[A-Za-z0-9-]+)\s+(.*?)\s*（(P[0-3])）(?:~~)?(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$")
CH_RE = re.compile(r"(?m)^##\s+(\d{2})、")
CELL_RE = re.compile(r"(?m)^\|\s*(判断依据)\s*\|\s*(.*?)\s*\|\s*$")
PUNCT_RE = re.compile(r"[\s，。；：、（）()【】\[\]“”\"'!！?？\-—_/]+")
NUM_RE = re.compile(r"\d+")


def norm_title(t):
    t = PUNCT_RE.sub("", t or "")
    return NUM_RE.sub("", t)


def parse(book):
    text = io.open(book, encoding="utf-8-sig", errors="replace").read()
    chs = [(m.start(), m.group(1)) for m in CH_RE.finditer(text)]
    rows = []
    for m in TC_RE.finditer(text):
        start = m.end()
        nxt = TC_RE.search(text, start)
        block = text[start:nxt.start() if nxt else len(text)]
        basis = dict(CELL_RE.findall(block)).get("判断依据", "")
        ch = "??"
        for pos, no in chs:
            if pos < m.start():
                ch = no
        rows.append({"tc": m.group(1), "title": m.group(2), "prio": m.group(3),
                     "ch": ch, "basis": basis[:80],
                     "nt": norm_title(m.group(2))})
    return rows


def groups(rows, threshold=0.72, use_basis=False):
    parent = {r["tc"]: r["tc"] for r in rows}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    pairs = []
    for i in range(len(rows)):
        for j in range(i + 1, len(rows)):
            a, b = rows[i], rows[j]
            if a["ch"] != b["ch"]:
                continue
            ts = difflib.SequenceMatcher(None, a["nt"], b["nt"]).ratio()
            bs = difflib.SequenceMatcher(None, norm_title(a["basis"]), norm_title(b["basis"])).ratio()
            if ts >= threshold or (use_basis and bs >= 0.85):
                pairs.append({"a": a["tc"], "b": b["tc"], "ch": a["ch"],
                              "title_sim": round(ts, 3), "basis_sim": round(bs, 3),
                              "a_title": a["title"], "b_title": b["title"]})
                union(a["tc"], b["tc"])
    buckets = {}
    for r in rows:
        root = find(r["tc"])
        buckets.setdefault(root, []).append(r["tc"])
    glist = []
    for root, tcs in buckets.items():
        if len(tcs) > 1:
            by = {r["tc"]: r for r in rows}
            glist.append({"ch": by[root]["ch"], "tcs": sorted(tcs),
                          "titles": [by[t]["title"] for t in sorted(tcs)],
                          "pairs": [p for p in pairs if p["a"] in tcs and p["b"] in tcs]})
    glist.sort(key=lambda g: (g["ch"], g["tcs"][0]))
    return pairs, glist


def selftest():
    rows = [
        {"tc": "TC-QP1-01", "title": "生效区间左向重叠五类保存被拦截", "prio": "P0", "ch": "01", "basis": "判重", "nt": norm_title("生效区间左向重叠五类保存被拦截")},
        {"tc": "TC-QP1-02", "title": "生效区间左向重叠六类保存被拦截", "prio": "P0", "ch": "01", "basis": "判重", "nt": norm_title("生效区间左向重叠六类保存被拦截")},
        {"tc": "TC-QP1-03", "title": "产品类型下拉五选项", "prio": "P1", "ch": "01", "basis": "字段", "nt": norm_title("产品类型下拉五选项")},
    ]
    pairs, gl = groups(rows, 0.7)
    ok = (len(gl) == 1 and len(gl[0]["tcs"]) == 2 and "TC-QP1-03" not in gl[0]["tcs"])
    print("  %s 样例：组=%d（应1）组内=%s（应01/02）"
          % ("✓" if ok else "✗", len(gl), gl[0]["tcs"] if gl else "无"))
    print("[%s] r3_group selftest %s" % ("GREEN" if ok else "RED", "全过" if ok else "有失败项"))
    return 0 if ok else 1


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--threshold", type=float, default=0.72)
    ap.add_argument("--basis", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.book or not os.path.isfile(a.book):
        print("[ERROR] --book 不存在")
        return 2
    rows = parse(a.book)
    pairs, glist = groups(rows, a.threshold, a.basis)
    if a.json:
        print(json.dumps({"pairs": pairs, "groups": glist}, ensure_ascii=False, indent=1))
    else:
        print("=== R3 相似度分组 ===")
        print("TC=%d；疑似重复组=%d；组内对=%d" % (len(rows), len(glist), len(pairs)))
        for g in glist:
            print("[组] 章 %s：%s" % (g["ch"], "、".join(g["tcs"])))
            for t in g["titles"]:
                print("    - %s" % t)
        print("结论：疑似重复组 %d 组 / %d 对（人工判读，不判违规）" % (len(glist), len(pairs)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
