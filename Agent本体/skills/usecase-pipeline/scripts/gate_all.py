# -*- coding: utf-8 -*-
"""gate_all.py — 用例册四道门禁并行跑（v1 2026-12-14）

解决：生成/修复收尾时 lint(分章)→lint(成册)→assemble→governance 串行执行（约 20~30 秒）。
并行跑四个独立只读校验，汇总结果；任一非零 → 退出码 1。门禁语义不变，仅并行化。

用法：
  python gate_all.py --book <成册.md> --chapter-dir <分章目录> --governance <治理.json> \
      [--strategy-card <BRIEF.md>] [--letters Q] [--historical-exempt]
"""
import argparse, concurrent.futures as cf, glob, io, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SKILLS_ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))   # Agent本体/skills
LINT = os.path.join(SKILLS_ROOT, "usecase-generator", "scripts", "md_casebook_lint.py")
ASSEMBLE = os.path.join(HERE, "assemble.py")
GOV = os.path.join(HERE, "governance_manifest.py")


def run(name, cmd, cwd=None):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    tail = (p.stdout or "").strip().splitlines()
    summary = tail[-1] if tail else (p.stderr or "").strip().splitlines()[-1:] or ""
    if isinstance(summary, list):
        summary = summary[-1] if summary else ""
    return name, p.returncode, summary, p.stdout or p.stderr or ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book", required=True)
    ap.add_argument("--chapter-dir", required=True)
    ap.add_argument("--governance", required=True)
    ap.add_argument("--strategy-card")
    ap.add_argument("--letters", default=None, help="拍板编号首字母集；不传时按 Q 并告警（assemble 自身默认 FMN，必须显式对齐）")
    ap.add_argument("--historical-exempt", action="store_true")
    ap.add_argument("--lint-warn", action="store_true", help="规范级只提醒（存量册重装用；透传给 md_casebook_lint）")
    ap.add_argument("--json", action="store_true", help="输出机器可读 JSON 结果")
    a = ap.parse_args()
    if not a.letters:
        a.letters = "Q"
        print("[WARN] 未传 --letters，按 Q 处理；新需求请显式传拍板字母集（勿与 assemble 默认 FMN 混用）")

    lint_extra = ["--lint-warn"] if a.lint_warn else []
    chapters = sorted(glob.glob(os.path.join(a.chapter_dir, "*.md")))
    chapters = [c for c in chapters if not os.path.basename(c).startswith("_")]
    if not chapters:
        sys.exit("[ERROR] 分章目录无 md：%s" % a.chapter_dir)

    tasks = [
        ("lint-分章", [sys.executable, LINT] + chapters + ["--strict"] + lint_extra),
        ("lint-成册", [sys.executable, LINT, a.book, "--book", "--strict"] + lint_extra),
        ("assemble", [sys.executable, ASSEMBLE, "--dir", ".", "--check-only", "--letters", a.letters,
                      "--governance-manifest", os.path.abspath(a.governance)]
         + (["--strategy-card", os.path.abspath(a.strategy_card)] if a.strategy_card else [])
         + (["--historical-exempt"] if a.historical_exempt else [])),
        ("governance", [sys.executable, GOV, "--manifest", a.governance, "--md", a.book]
         + (["--historical-exempt"] if a.historical_exempt else [])),
    ]
    results = []
    with cf.ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(run, n, c, a.chapter_dir if n == "assemble" else None): n for n, c in tasks}
        for f in cf.as_completed(futs):
            results.append(f.result())

    order = {n: i for i, (n, _c) in enumerate(tasks)}
    results.sort(key=lambda r: order.get(r[0], 99))
    if a.json:
        import json as _json
        print(_json.dumps([{"name": n, "rc": rc, "summary": s, "raw_tail": raw[-2000:]}
                           for n, rc, s, raw in results], ensure_ascii=False, indent=1))
        sys.exit(0 if all(rc == 0 for _n, rc, _s, _r in results) else 1)
    bad = 0
    print("=== 门禁并行结果 ===")
    for name, rc, summary, raw in results:
        mark = "OK  " if rc == 0 else "FAIL"
        if rc != 0:
            bad += 1
        print("[%s] %-10s rc=%d | %s" % (mark, name, rc, str(summary)[:160]))
    if bad:
        print("\n--- 失败详情（stderr/stdout 末尾）---")
        for name, rc, _s, raw in results:
            if rc != 0:
                print("\n[%s]\n%s" % (name, raw[-1500:]))
    print("\n结论：%s" % ("全绿" if bad == 0 else "%d 项失败" % bad))
    sys.exit(0 if bad == 0 else 1)


if __name__ == "__main__":
    main()
