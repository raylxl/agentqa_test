# -*- coding: utf-8 -*-
"""provenance_check.py — 用例出处（溯源）门禁（A 方案 v1 2026-12-16）

判据：每条 TC 的「判断依据」必须含 `（源：…）`，且至少一个可识别来源：
  需求 v4 §x / 理解说明 vN §x / 答疑 Qn / 交互稿 §x / 域标准 §x / 拍板 Sx·Tx·Rx·#n / 变更 CHG-n。
硬性：无源、源为空、无任何可识别来源。
提醒：理解说明版本不是当前正本、源块多处、非规范写法（仍可读）。
只读；报告写 `_provenance_check.json/.md`（--no-write 可关）。

用法：
  python provenance_check.py --book <成册.md> [--understanding-version v15] [--warn-only] [--no-write] [--json]
  python provenance_check.py --selftest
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
REQ = re.compile(r"(?:需求\s*v4|v4\s*需求)\s*(?:§\s*)?([^\s；;]*)")
UND = re.compile(r"理解说明\s*v?(\d+)\s*(?:§\s*)?([^\s；;]*)")
QA = re.compile(r"(?:答疑\s*)?Q(\d{1,2})\b")
PROTO = re.compile(r"交互稿\s*§?\s*([一二三四五六七八九十百零〇\d][^\s；;]*)")
DOMAIN = re.compile(r"域标准\s*§?\s*(\d+(?:\.\d+)*)")
DECISION = re.compile(r"拍板\s*(#?\d+|[STR]\d+)")
CHANGE = re.compile(r"CHG-(\d+)")
CHANGE2 = re.compile(r"需求变更\s*([A-Z]\d+(?:·[0-9-]+)?)")
WCODE = re.compile(r"^(?:变更\s*)?[A-Z]\d+(?:·[0-9-]+)?$")
UND_ANY = re.compile(r"^理解说明.*$")
REQ_OTHER = re.compile(r"[^\s；;]+需求")
STANDARD = re.compile(r"([一-龥A-Za-z0-9_]+(?:标准|规范)(?:_v[\d.]+)?)\s*(§[^\s；;]+)")
GENERAL_STD = re.compile(r"通用规范|通用_[^；;]+规范|《[^》]+》|规范\s*§")


def read(path):
    return io.open(path, encoding="utf-8-sig", errors="replace").read()


def parse(text):
    matches = list(TC_HEAD.finditer(text))
    out = []
    for i, m in enumerate(matches):
        if m.group(0).startswith("#### ~~"):
            continue
        block = text[m.end():matches[i + 1].start() if i + 1 < len(matches) else len(text)]
        cells = {cm.group(1): cm.group(2) for cm in CELL_RE.finditer(block)}
        out.append({
            "id": m.group(1), "title": m.group(2), "prio": m.group(3),
            "line": text[:m.start()].count("\n") + 1,
            "basis": cells.get("判断依据", ""),
            "cells": cells,
        })
    return out


def current_version(book_text):
    m = re.search(r"理解说明\s*v(\d+)", book_text)
    return "v" + m.group(1) if m else ""


PREFIX = {"understanding": "理解说明 v15", "req": "需求 v4", "domain": "域标准",
          "decision": "拍板", "change": "变更", "qa": "答疑", "proto": "交互稿"}
NOTE = re.compile(r"WB TC_|T\d+ 生效|质检回写轮|口径 #|^\d{4}-\d{2}-\d{2}")


def classify_sources(content):
    tokens = []
    last_kind, last_prefix = None, ""
    for part in re.split(r"[；;/]", content):
        p = part.strip()
        if not p:
            continue
        kind = "other"
        if REQ.search(p):
            kind = "req"
        elif UND.search(p):
            kind = "understanding"
        elif QA.search(p):
            kind = "qa"
        elif PROTO.search(p):
            kind = "proto"
        elif DOMAIN.search(p):
            kind = "domain"
        elif DECISION.search(p):
            kind = "decision"
        elif CHANGE.search(p):
            kind = "change"
        elif CHANGE2.search(p) or WCODE.search(p):
            kind = "change"
        elif STANDARD.search(p) or GENERAL_STD.search(p) or "红线" in p:
            kind = "standard"
        elif UND_ANY.search(p):
            kind = "understanding"
        elif REQ_OTHER.search(p) and p.strip().startswith("需求"):
            kind = "req"
        elif "拍板" in p or "用户确认" in p:
            kind = "decision"
        elif "标准" in p or "规范" in p or "矩阵" in p or "参考" in p:
            kind = "domain"
        elif "需求原文" in p or "源需求" in p or "需求文档" in p or "需求" in p:
            kind = "req"
            p = p.replace("需求原文", "需求 v4").replace("源需求", "需求 v4").replace("需求文档", "需求 v4")
            if not p.startswith("需求"):
                p = "需求 v4 " + p
        elif re.search(r"Q\d|QN", p):
            kind = "qa"
        elif NOTE.search(p) or re.search(r"观察项|复制|编辑|修改记录|PS|切换衔接|TN", p):
            kind = "note"
        elif "§" in p or re.match(r"^[§#]?\d", p) or re.match(r"^[§]?[一二三四五六七八九十]+", p):
            if last_kind:
                kind = last_kind
                p = last_prefix + " " + p
        if kind == "other":
            kind = "note"  # 源块内的解释性片段，不当作来源
        if kind in PREFIX:
            last_kind = kind
            last_prefix = PREFIX.get(kind, "")
            if kind == "understanding":
                last_prefix = "理解说明 v15"
            elif kind == "req":
                last_prefix = "需求 v4"
        tokens.append({"kind": kind, "text": p})
    return tokens


def check(book_path, version=None):
    text = read(book_path)
    cur = version or current_version(text)
    hard, warn, rows = [], [], []
    for tc in parse(text):
        basis = tc["basis"]
        blocks = SRC_BLOCK.findall(basis) + SRC_BLOCK_HALF.findall(basis)
        if not blocks:
            hard.append({"id": tc["id"], "line": tc["line"], "kind": "no_source", "msg": "判断依据无（源：…）"})
            continue
        if len(blocks) > 1:
            warn.append({"id": tc["id"], "line": tc["line"], "kind": "multi_source", "msg": "判断依据含 %d 处源块（建议合并为一处）" % len(blocks)})
        tokens = []
        for b in blocks:
            tokens += classify_sources(b)
        if not tokens:
            hard.append({"id": tc["id"], "line": tc["line"], "kind": "empty_source", "msg": "源块为空"})
            continue
        known = [t for t in tokens if t["kind"] != "other"]
        if not known:
            hard.append({"id": tc["id"], "line": tc["line"], "kind": "unrecognized", "msg": "无任何可识别来源：%s" % "；".join(t["text"] for t in tokens)[:120]})
        for t in tokens:
            if t["kind"] == "understanding":
                m = UND.search(t["text"])
                if cur and m and ("v" + m.group(1)) != cur:
                    warn.append({"id": tc["id"], "line": tc["line"], "kind": "stale_version",
                                 "msg": "理解说明版本 %sv 非当前 %s：%s" % (m.group(1), cur, t["text"][:80])})
            if t["kind"] == "other":
                warn.append({"id": tc["id"], "line": tc["line"], "kind": "noncanonical", "msg": "非规范来源：%s" % t["text"][:80]})
        rows.append({"id": tc["id"], "title": tc["title"], "prio": tc["prio"], "line": tc["line"], "tokens": tokens})
    return {"ok": not hard, "current_version": cur, "total": len(rows), "rows": rows, "hard": hard, "warn": warn}


def render_md(r):
    lines = ["# 用例出处（溯源）门禁报告", "",
             "> 每条 TC 的判断依据须含 `（源：…）` 且至少一个可识别来源；硬性非零先修。", "",
             "| 项 | 值 |", "| --- | --- |",
             "| 当前理解说明正本 | %s |" % (r.get("current_version") or "?"),
             "| 扫描 TC | %d |" % r["total"],
             "| 硬性 | %d |" % len(r["hard"]),
             "| 提醒 | %d |" % len(r["warn"]), ""]
    for label, key in (("硬性", "hard"), ("提醒", "warn")):
        items = r.get(key) or []
        lines += ["## %s（%d）" % (label, len(items)), ""]
        if not items:
            lines += ["无", ""]
            continue
        lines += ["| # | TC | 行 | 类型 | 一句话 |", "| ---: | --- | ---: | --- | --- |"]
        for i, it in enumerate(items, 1):
            lines.append("| %d | %s | %s | %s | %s |" % (i, it.get("id", ""), it.get("line", ""), it.get("kind", ""), str(it.get("msg", "")).replace("|", "\\|")))
        lines.append("")
    return "\n".join(lines)


def selftest():
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "book.md")
        io.open(p, "w", encoding="utf-8", newline="\n").write("""# T

> 理解说明 v15

#### TC-A-01 有源（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. x |
| 操作步骤 | 1. y |
| 预期结果 | 1. z |
| 判断依据 | 规则（源：需求 v4 §3.2；答疑 Q10；交互稿 §2；理解说明 v15 §15.11；域标准 §5.4） |
| 测试方法 | 场景法 |

#### TC-A-02 无源（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. x |
| 操作步骤 | 1. y |
| 预期结果 | 1. z |
| 判断依据 | 规则，没有源 |
| 测试方法 | 场景法 |

#### TC-A-03 旧版（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 1. x |
| 操作步骤 | 1. y |
| 预期结果 | 1. z |
| 判断依据 | 规则（源：理解说明 v2 §3.2） |
| 测试方法 | 场景法 |
""")
        r = check(p)
        assert not r["ok"], r
        assert any(x["kind"] == "no_source" for x in r["hard"]), r["hard"]
        assert any(x["kind"] == "stale_version" for x in r["warn"]), r["warn"]
        print("[SELFTEST] OK hard=%d warn=%d" % (len(r["hard"]), len(r["warn"])))
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--understanding-version")
    ap.add_argument("--out-json")
    ap.add_argument("--out-md")
    ap.add_argument("--no-write", action="store_true")
    ap.add_argument("--warn-only", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.book or not os.path.isfile(a.book):
        ap.error("--book 必填")
    r = check(a.book, a.understanding_version)
    # 2026-12-16 堵 fail-open：0 条 TC 时 hard=[] 会假绿（空册/GBK 编码/标题格式不符）
    if r["total"] == 0:
        print("[ERROR] 正本册解析到 0 条 TC——溯源门无法比对（检查标题格式：#### TC-xxx 标题（P0）与编码）")
        return 2
    if not a.no_write:
        out_dir = os.path.dirname(os.path.abspath(a.book))
        io.open(a.out_json or os.path.join(out_dir, "_provenance_check.json"), "w", encoding="utf-8", newline="\n").write(json.dumps(r, ensure_ascii=False, indent=1) + "\n")
        io.open(a.out_md or os.path.join(out_dir, "_provenance_check.md"), "w", encoding="utf-8", newline="\n").write(render_md(r) + "\n")
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=1))
    else:
        print("=== 用例出处（溯源）门禁 ===")
        print("TC=%d 硬性=%d 提醒=%d 正本=%s" % (r["total"], len(r["hard"]), len(r["warn"]), r.get("current_version") or "?"))
        for it in r["hard"][:20]:
            print("[HARD] %s:%s %s %s" % (it.get("id"), it.get("line"), it.get("kind"), it.get("msg", "")[:160]))
        print("结论：%s（溯源门不替代 A/B）" % ("全绿" if r["ok"] else "需修 %d 项" % len(r["hard"])))
    return 0 if r["ok"] or a.warn_only else 1


if __name__ == "__main__":
    sys.exit(main())
