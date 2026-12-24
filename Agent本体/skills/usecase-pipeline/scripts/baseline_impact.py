# -*- coding: utf-8 -*-
"""baseline_impact.py — 基线规则传播影响清单（零风险档 v1 2026-12-16）

目的：新规则（如 Q1~Q18）会传导到基线 TC；本脚本把“规则关键词→命中 TC”列成清单，
供门禁 A 逐条判“改/不改”。只豁免 W08 历史尾标，不豁免规则传播。

规则 JSON 格式：
  [{"id":"Q11","keywords":["箱数","出库打包箱数"],"note":"..."}, ...]
或 {"rules":[...]}

用法：
  python baseline_impact.py --chapter-dir <分章目录> --rules <rules.json> [--out <md>] [--json]
  python baseline_impact.py --selftest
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


def read_text(path):
    return io.open(path, encoding="utf-8-sig", errors="replace").read()


def iter_tcs(text):
    matches = list(TC_HEAD.finditer(text))
    for i, m in enumerate(matches):
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        block = text[start:end]
        cells = {cm.group(1): cm.group(2) for cm in CELL_RE.finditer(block)}
        yield {
            "id": m.group(1),
            "title": m.group(2),
            "prio": m.group(3),
            "line": text[:m.start()].count("\n") + 1,
            "cells": cells,
        }


def load_rules(path):
    d = json.load(io.open(path, encoding="utf-8-sig"))
    rules = d.get("rules") if isinstance(d, dict) else d
    if not isinstance(rules, list):
        raise ValueError("规则 JSON 必须是数组或 {rules:[...]}")
    out = []
    for r in rules:
        if not isinstance(r, dict) or not r.get("id"):
            continue
        kws = r.get("keywords") or []
        if isinstance(kws, str):
            kws = [kws]
        out.append({"id": str(r["id"]), "keywords": [str(k) for k in kws if str(k).strip()],
                    "note": str(r.get("note") or "")})
    return out


def chapter_files(chapter_dir):
    """分章目录下所有 .md（排除 _ 前缀的汇总/临时文件）——与 fix_regress/challenger_preflight 一致。"""
    return [p for p in sorted(glob.glob(os.path.join(chapter_dir, "*.md")))
            if not os.path.basename(p).startswith("_")]


def scan(chapter_dir, rules):
    tcs = []
    for path in chapter_files(chapter_dir):
        fname = os.path.basename(path)
        for tc in iter_tcs(read_text(path)):
            tc["file"] = fname
            tcs.append(tc)
    result = []
    total = 0
    for rule in rules:
        hits = []
        for tc in tcs:
            text = " ".join([tc["title"]] + list(tc["cells"].values()))
            for kw in rule["keywords"]:
                if kw and kw in text:
                    hits.append({"tc": tc["id"], "file": tc["file"], "title": tc["title"], "matched": kw})
                    break
        total += len(hits)
        result.append({"id": rule["id"], "keywords": rule["keywords"], "note": rule["note"], "hits": hits})
    return {"rules": result, "total_hits": total, "tc_total": len(tcs)}


def render_md(data):
    lines = ["# 基线规则传播影响清单", "",
             "> 只报不改；门禁 A 逐条判“改/不改”。只豁免 W08 历史尾标，不豁免规则传播。", "",
             "| 项 | 值 |", "| --- | --- |",
             "| 规则数 | %d |" % len(data["rules"]),
             "| 命中 TC 次 | %d |" % data["total_hits"],
             "| 扫描 TC | %d |" % data["tc_total"], ""]
    for r in data["rules"]:
        lines += ["## %s（命中 %d）%s" % (r["id"], len(r["hits"]), ("— " + r["note"]) if r["note"] else ""), ""]
        if not r["hits"]:
            lines += ["无", ""]
            continue
        lines += ["| # | TC | 文件 | 标题 | 命中词 |", "| ---: | --- | --- | --- | --- |"]
        for i, h in enumerate(r["hits"], 1):
            lines.append("| %d | %s | %s | %s | %s |" % (i, h["tc"], h["file"], h["title"][:80].replace("|", "\\|"), h["matched"]))
        lines.append("")
    return "\n".join(lines)


def selftest():
    with tempfile.TemporaryDirectory() as td:
        io.open(os.path.join(td, "sH_测试.md"), "w", encoding="utf-8", newline="\n").write(
            """## 十八、测试（2 条）

#### TC-X-01 箱数空（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 出库打包箱数为空 |
| 操作步骤 | 订单处理 |
| 预期结果 | 不产生 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |

#### TC-X-02 物流（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 物流公司=中通 |
| 操作步骤 | 查询 |
| 预期结果 | 展示 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |
"""
        )
        rules = os.path.join(td, "rules.json")
        io.open(rules, "w", encoding="utf-8", newline="\n").write(json.dumps(
            [{"id": "Q11", "keywords": ["箱数"]}, {"id": "Q12", "keywords": ["物流公司"]}],
            ensure_ascii=False, indent=1))
        # 2026-12-16 非 s*.md 分章（01_/中文名）曾被静默跳过；_ 前缀的汇总册必须跳过
        io.open(os.path.join(td, "01_测试.md"), "w", encoding="utf-8", newline="\n").write(
            """## 一、测试（1 条）

#### TC-Y-01 箱数必填（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 箱数为空 |
| 操作步骤 | 提交 |
| 预期结果 | 拦截 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |
""")
        io.open(os.path.join(td, "_汇总.md"), "w", encoding="utf-8", newline="\n").write(
            """## 汇总（1 条）

#### TC-Z-01 箱数汇总（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 箱数 |
| 操作步骤 | 汇总 |
| 预期结果 | 展示 |
| 判断依据 | 源：测试 |
| 测试方法 | 场景法 |
""")
        data = scan(td, load_rules(rules))
        assert data["tc_total"] == 3, data  # sH 2 条 + 01_ 1 条；_汇总 不算
        assert data["total_hits"] == 3, data
        assert data["rules"][0]["hits"][0]["tc"] == "TC-Y-01", data
        assert "TC-X-01" in [h["tc"] for h in data["rules"][0]["hits"]], data
        print("[SELFTEST] OK rules=%d hits=%d tc_total=%d" % (len(data["rules"]), data["total_hits"], data["tc_total"]))
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--chapter-dir")
    ap.add_argument("--rules")
    ap.add_argument("--out")
    ap.add_argument("--require-all", action="store_true", help="每条规则必须至少 1 个命中，否则红")
    ap.add_argument("--approved", help='批准缺口规则 JSON，如 {"missing":["Q12"]}（裸数组 ["Q12"] 也兼容）')
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.chapter_dir or not a.rules:
        ap.error("--chapter-dir/--rules 必填（或 --selftest）")
    # 2026-12-16 目录写错不能 rc=0 全 0（那是假绿）
    if not os.path.isdir(a.chapter_dir):
        print("[ERROR] --chapter-dir 不存在：%s" % a.chapter_dir)
        return 2
    rules = load_rules(a.rules)
    data = scan(a.chapter_dir, rules)
    # 2026-12-16 默认写 cwd，不污染只读快照目录（runbook 要求快照目录只读）
    out = a.out or "_baseline_impact.md"
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    io.open(out, "w", encoding="utf-8", newline="\n").write(render_md(data) + "\n")
    if a.json:
        print(json.dumps(data, ensure_ascii=False, indent=1))
    else:
        print("[OK] %s（规则=%d 命中=%d）" % (out, len(data["rules"]), data["total_hits"]))
    if a.require_all:
        approved = set()
        if a.approved:
            # 2026-12-16 与 coverage_parity 统一：{"missing":[...]}；裸数组也兼容
            if not os.path.isfile(a.approved):
                print("[WARN] --approved 不存在，按无批准处理：%s" % a.approved, file=sys.stderr)
            else:
                d = json.load(io.open(a.approved, encoding="utf-8-sig"))
                d = d.get("missing") if isinstance(d, dict) else d
                if not isinstance(d, list):
                    print('[ERROR] approved JSON 非法：需要 {"missing":[...]} 或数组')
                    return 2
                approved = {str(x) for x in d}
        gaps = [r["id"] for r in data["rules"] if not r["hits"] and r["id"] not in approved]
        if gaps:
            print("[FAIL] 规则未落位：%s（加 --approved 或补 TC）" % ", ".join(gaps))
            return 1
        print("[OK] 所有规则均有命中或已批准")
    return 0


if __name__ == "__main__":
    sys.exit(main())
