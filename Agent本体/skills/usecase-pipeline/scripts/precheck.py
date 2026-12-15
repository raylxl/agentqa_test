# -*- coding: utf-8 -*-
"""precheck.py — 门禁前预检统一入口（v2 2026-12-15·只报不改）

一次跑：lint(分章) / lint(成册) / assemble --check-only / governance / anchor_check / R3_scan
        / fix_regress（修复回归包：BOM/四格编号/预期跨引用/机制括号/章节计数/导出列/政策键）
        / policy_key_scan（跨章造数政策键冲突；预检内以 --warn-only 信息位运行）。
八道均为只读脚本；任一非零 → 退出码 1。**预检不替代门禁 A/B**，只减少修复轮次。

用法：
  python precheck.py --book <成册.md> --chapter-dir <分章目录> --governance <治理.json> \
      [--pre <_PRE.md>] [--understanding <理解说明.md>] [--base-data <基础信息.md>] \
      [--letters Q] [--strategy-card <BRIEF.md>] [--skip-gates] [--json]
  python precheck.py --selftest
"""
import argparse, concurrent.futures as cf, glob, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SKILLS_ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
LINT = os.path.join(SKILLS_ROOT, "usecase-generator", "scripts", "md_casebook_lint.py")
ASSEMBLE = os.path.join(HERE, "assemble.py")
GOV = os.path.join(HERE, "governance_manifest.py")
ANCHOR = os.path.join(HERE, "anchor_check.py")
R3 = os.path.join(HERE, "R3_scan.py")
FIXREG = os.path.join(HERE, "fix_regress.py")
PKS = os.path.join(HERE, "policy_key_scan.py")
AMT = os.path.join(HERE, "amount_audit.py")
R3G = os.path.join(HERE, "r3_group.py")

def run(name, cmd, cwd=None):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    tail = (p.stdout or "").strip().splitlines()
    summary = tail[-1] if tail else ((p.stderr or "").strip().splitlines() or [""])[-1]
    return name, p.returncode, summary, (p.stdout or "") + (p.stderr or "")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book", required=False)
    ap.add_argument("--chapter-dir", required=False)
    ap.add_argument("--governance", required=False)
    ap.add_argument("--pre")
    ap.add_argument("--intro")
    ap.add_argument("--footer")
    ap.add_argument("--understanding")
    ap.add_argument("--base-data")
    ap.add_argument("--letters", default="Q")
    ap.add_argument("--strategy-card")
    ap.add_argument("--skip-gates", action="store_true", help="只跑 anchor/R3（快速内容预检）")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        for s in (LINT, ASSEMBLE, GOV, ANCHOR, R3, FIXREG, PKS, AMT, R3G):
            assert os.path.isfile(s), s
        print("[SELFTEST] OK (scripts exist)")
        return
    if not (a.book and a.chapter_dir and (a.governance or a.skip_gates)):
        ap.error("--book/--chapter-dir 必填；非 --skip-gates 时 --governance 必填")

    chapters = sorted(glob.glob(os.path.join(a.chapter_dir, "[0-9][0-9]_*.md")))
    tasks = []
    if not a.skip_gates:
        tasks += [
            ("lint-分章", [sys.executable, LINT] + chapters + ["--strict"]),
            ("lint-成册", [sys.executable, LINT, a.book, "--book", "--strict"]),
            ("assemble", [sys.executable, ASSEMBLE, "--dir", ".", "--check-only", "--letters", a.letters,
                          "--governance-manifest", os.path.abspath(a.governance)]
             + (["--strategy-card", os.path.abspath(a.strategy_card)] if a.strategy_card else [])),
            ("governance", [sys.executable, GOV, "--manifest", a.governance, "--md", a.book]),
        ]
    tasks += [
        ("anchor", [sys.executable, ANCHOR, "--book", a.book]
         + (["--pre", a.pre] if a.pre else [])
         + (["--understanding", a.understanding] if a.understanding else [])
         + (["--base-data", a.base_data] if a.base_data else [])),
        ("R3", [sys.executable, R3, "--book", a.book]),
        ("fix-regress", [sys.executable, FIXREG, "--book", a.book, "--chapter-dir", a.chapter_dir]
         + (["--pre", a.pre] if a.pre else [])
         + (["--intro", a.intro] if a.intro else [])
         + (["--footer", a.footer] if a.footer else [])
         + (["--brief", a.strategy_card] if a.strategy_card else [])),
        ("policy-key", [sys.executable, PKS, "--book", a.book, "--warn-only"]),
        ("amount-audit", [sys.executable, AMT, "--book", a.book, "--warn-only"]),
        ("r3-group", [sys.executable, R3G, "--book", a.book]),
    ]
    results = []
    with cf.ThreadPoolExecutor(max_workers=min(10, len(tasks))) as ex:
        futs = {ex.submit(run, n, c, a.chapter_dir if n == "assemble" else None): n for n, c in tasks}
        for f in cf.as_completed(futs):
            results.append(f.result())
    order = {n: i for i, (n, _c) in enumerate(tasks)}
    results.sort(key=lambda r: order.get(r[0], 99))
    bad = [r for r in results if r[1] != 0]
    if a.json:
        print(json.dumps([{"name": n, "rc": rc, "summary": s, "raw_tail": raw[-1500:]}
                          for n, rc, s, raw in results], ensure_ascii=False, indent=1))
    else:
        print("=== 门禁前预检（只报不改）===")
        for n, rc, s, raw in results:
            print("[%s] %-8s rc=%d | %s" % ("OK  " if rc == 0 else "FAIL", n, rc, str(s)[:160]))
        if bad:
            print("\n--- 失败详情 ---")
            for n, rc, _s, raw in bad:
                print("\n[%s]\n%s" % (n, raw[-1200:]))
        print("\n结论：%s（预检不替代门禁 A/B）" % ("全绿" if not bad else "%d 项待处理" % len(bad)))
    sys.exit(0 if not bad else 1)

if __name__ == "__main__":
    main()
