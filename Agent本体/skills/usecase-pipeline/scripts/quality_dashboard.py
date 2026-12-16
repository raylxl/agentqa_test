# -*- coding: utf-8 -*-
"""quality_dashboard.py — 用例质量看板（P2 v1 2026-12-16）

四维看板：机械（precheck 13 项）／语义（A/B 状态）／覆盖（coverage_parity）／溯源（provenance_check）。
只读；输出 `_quality_board.md`。语义维度由 A/B 结论传入（green/yellow/red/pending）。

用法：
  python quality_dashboard.py --book <成册> --chapter-dir <分章> --governance <治理.json> \
      --baseline-book <基线册> --required-tags "Q1~Q18,3.1~3.9" [--approved <批准.json>] [--requirement <需求.md>] \
      [--ab-status pending|green|yellow|red] [--out <看板.md>]
  python quality_dashboard.py --selftest
"""
import argparse
import io
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PRECHECK = os.path.join(HERE, "precheck.py")
COV = os.path.join(HERE, "coverage_parity.py")
PROV = os.path.join(HERE, "provenance_check.py")


def run_json(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    text = p.stdout or ""
    try:
        data = json.loads(text)
        return p.returncode, data, text
    except Exception:
        return p.returncode, None, text


def color(ok, warn=False):
    if not ok:
        return "红"
    return "黄" if warn else "绿"


def build(mech, sem, cov, prov):
    # 2026-12-16 四维统一 fail-closed：门没跑（None/空）≠ 绿；覆盖未跑记黄
    mech_ok = bool(mech) and all(x.get("rc") == 0 for x in mech)
    prov_ok = bool(prov) and not (prov.get("hard") or [])
    cov_ran = bool(cov)
    cov_ok = cov_ran and bool(cov.get("ok"))
    sem_status = (sem or "pending").lower()
    sem_ok = sem_status == "green"
    overall_ok = mech_ok and cov_ok and prov_ok and sem_ok
    has_warn = (not cov_ran) or bool((prov or {}).get("warn")) or sem_status in ("yellow", "pending")
    rows = [
        ("机械", color(mech_ok), "precheck 未跑（非 JSON 输出）" if not mech else
         "precheck %d 项；失败：%s" % (len(mech), ", ".join(x.get("name", "?") for x in mech if x.get("rc") != 0) or "无")),
        ("语义", color(sem_ok, sem_status in ("yellow", "pending")), "A/B 状态=%s" % sem_status),
        ("覆盖", "黄" if not cov_ran else color(cov_ok), "未跑（未提供 --baseline-book）" if not cov_ran else
         "缺失=%d 降级=%d 断言变更=%d 需求缺口=%d 硬性=%d" % (
             len(cov.get("missing") or []), len(cov.get("downgraded") or []), len(cov.get("changed") or []),
             len(cov.get("required_gaps") or []), len(cov.get("hard") or []))),
        ("溯源", color(prov_ok, bool((prov or {}).get("warn"))), "未跑（非 JSON 输出）" if not prov else
         "硬性=%d 提醒=%d" % (len(prov.get("hard") or []), len(prov.get("warn") or []))),
    ]
    return {"overall": color(overall_ok, has_warn), "rows": rows}


def render(board):
    lines = ["# 用例质量看板", "",
             "> 四维：机械／语义／覆盖／溯源；总体红=不可交付，黄=有提醒/待 A/B，绿=可签发。", "",
             "| 维度 | 状态 | 证据 |", "| --- | --- | --- |"]
    for name, st, ev in board["rows"]:
        lines.append("| %s | %s | %s |" % (name, st, ev.replace("|", "\\|")))
    lines += ["", "## 总体", "", "**%s**" % board["overall"]]
    return "\n".join(lines)


def selftest():
    mech = [{"name": "lint", "rc": 0}, {"name": "assemble", "rc": 1}]
    cov = {"ok": False, "missing": ["TC-A"], "downgraded": [], "changed": [], "required_gaps": ["Q4"], "hard": [1]}
    prov = {"hard": [], "warn": [1]}
    b = build(mech, "pending", cov, prov)
    assert b["overall"] == "红", b
    assert any(x[0] == "机械" and x[1] == "红" for x in b["rows"]), b
    print("[SELFTEST] OK overall=%s" % b["overall"])
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--chapter-dir")
    ap.add_argument("--governance")
    ap.add_argument("--baseline-book")
    ap.add_argument("--required-tags")
    ap.add_argument("--approved", help="书面批准 JSON（透传给 precheck 与 coverage_parity，避免两处结论不一致）")
    ap.add_argument("--requirement", help="需求原文/理解说明（透传给 precheck 与 coverage_parity，自动抽 Q/3.x）")
    ap.add_argument("--letters", default="Q", help="分章字母集（与 precheck 默认一致）")
    ap.add_argument("--ab-status", default="pending")
    ap.add_argument("--out")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.book or not a.chapter_dir:
        ap.error("--book/--chapter-dir 必填")
    pre_cmd = [sys.executable, "-X", "utf8", PRECHECK, "--book", a.book, "--chapter-dir", a.chapter_dir,
               "--governance", a.governance or "", "--letters", a.letters, "--lint-warn", "--json"]
    if a.baseline_book:
        pre_cmd += ["--baseline-book", a.baseline_book]
    if a.required_tags:
        pre_cmd += ["--required-tags", a.required_tags]
    if a.approved:
        pre_cmd += ["--approved", a.approved]
    if a.requirement:
        pre_cmd += ["--requirement", a.requirement]
    _, mech, _ = run_json(pre_cmd)
    mech = mech if isinstance(mech, list) else None
    # 2026-12-16 堵 fail-open：无基线时不再拼 None（原来 TypeError 崩），覆盖维度记「未跑」并置黄
    cov = None
    if a.baseline_book:
        cov_cmd = [sys.executable, "-X", "utf8", COV, "--baseline-book", a.baseline_book,
                   "--new-book", a.book, "--json", "--warn-only"]
        if a.required_tags:
            cov_cmd += ["--required-tags", a.required_tags]
        if a.approved:
            cov_cmd += ["--approved", a.approved]
        if a.requirement:
            cov_cmd += ["--requirement", a.requirement]
        _, cov, _ = run_json(cov_cmd)
        cov = cov if isinstance(cov, dict) else None
    _, prov, _ = run_json([sys.executable, "-X", "utf8", PROV, "--book", a.book, "--no-write", "--json"])
    prov = prov if isinstance(prov, dict) else None
    board = build(mech, a.ab_status, cov, prov)
    out = a.out or os.path.join(os.path.dirname(os.path.abspath(a.book)), "_quality_board.md")
    io.open(out, "w", encoding="utf-8", newline="\n").write(render(board) + "\n")
    red = board["overall"] == "红"
    print("%s %s（总体=%s）" % ("[RED]" if red else "[OK] ", out, board["overall"]))
    # 2026-12-16：看板规则是「总体红=不可交付」，退出码必须跟着红，否则调用方只看 rc 就放行了
    return 1 if red else 0


if __name__ == "__main__":
    sys.exit(main())
