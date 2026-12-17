# -*- coding: utf-8 -*-
"""precheck.py — 门禁前预检统一入口（v3 2026-12-16·只报不改）

一次跑：lint(分章) / lint(成册) / assemble --check-only / governance / challenger_preflight / coverage_parity / anchor_check / R3_scan
        / fix_regress（修复回归包：BOM/四格编号/预期跨引用/机制括号/章节计数/导出列/政策键）
        / policy_key_scan（跨章造数政策键冲突；预检内以 --warn-only 信息位运行）。
全部为只读脚本；任一非零 → 退出码 1。**预检不替代门禁 A/B**，只减少修复轮次。
门数：满配 15 道 = 基础 13 道 + 条件 2 道；基础 13 = 四道门禁 + 9 内容门（challenger-preflight/provenance/anchor/R3/fix-regress/policy-key/amount-audit/r3-group/coverage-parity；不传 --baseline-book 时 coverage-parity 跳过实跑 12 道）；条件 2 = coverage-seed（传 --seed 时）/ assertion-strength（传 --assertion-rules 时）。声明常量 FULL_GATE_COUNT 供 skill_lint 对账。
--skip-gates 只跳过 lint 分章 / lint 成册 / assemble / governance 四道，内容门照跑。
分章目录里的本地 _assemble.py 不会被预检代跑（它会写活源成册），请单独执行。

用法：
  python precheck.py --book <成册.md> --chapter-dir <分章目录> --governance <治理.json> \
      [--pre <_PRE.md>] [--understanding <理解说明.md>] [--base-data <基础信息.md>] \
      [--letters Q] [--strategy-card <BRIEF.md>] [--skip-gates] [--json]
  python precheck.py --selftest
"""
import argparse, concurrent.futures as cf, glob, json, os, re, subprocess, sys

FULL_GATE_COUNT = 15  # 满配门数（基础 13 + 条件 coverage-seed/assertion-strength 2）；skill_lint 对账以此为准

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
PREFLIGHT = os.path.join(HERE, "challenger_preflight.py")
COV = os.path.join(HERE, "coverage_parity.py")
PROV = os.path.join(HERE, "provenance_check.py")
SEED = os.path.join(HERE, "coverage_seed_check.py")
ASSERT = os.path.join(HERE, "assertion_strength_check.py")
# 分章命名白名单：s<字母或数字>_（sA~sL / s0 公共前置 / sW、sZ 等）或 NN_。放分章目录里的 README.md 等非分章 md
# 被当单文件成册模式 lint 会误报 W05，故必须白名单过滤而不是只排 _ 前缀
CHAPTER_RX = re.compile(r"^(s[0-9A-Z]|\d\d)_")

def run(name, cmd, cwd=None):
    # 子进程锁 UTF-8：不依赖机器级 PYTHONUTF8，否则非中文代码页下输出按 cp936 编码、这里按 utf-8 解成乱码
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, "PYTHONUTF8": "1"})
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
    ap.add_argument("--baseline-book", help="上一版已签发册；提供则跑覆盖等价门")
    ap.add_argument("--approved", help="覆盖等价批准 JSON")
    ap.add_argument("--provenance-version", help="当前理解说明正本版本（如 v15）；不传自动识别")
    ap.add_argument("--required-tags", help="覆盖门需求标签（逗号分隔，如 Q1,Q2,3.1）")
    ap.add_argument("--requirement", help="覆盖门需求原文/理解说明；自动抽 Q/3.x")
    ap.add_argument("--seed", help="覆盖种子 JSON（BRIEF §四 覆盖要求 {章:[token,...]}）；提供则跑覆盖种子检查")
    ap.add_argument("--assertion-rules", help="断言强度规则 JSON；提供则跑断言强度检查（第 15 项）")
    ap.add_argument("--skip-gates", action="store_true", help="跳过 lint 分章/lint 成册/assemble/governance 四项，仍跑内容门 8 项")
    ap.add_argument("--lint-warn", action="store_true", help="规范级只提醒（存量册重装用）")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        for s in (LINT, ASSEMBLE, GOV, ANCHOR, R3, FIXREG, PKS, AMT, R3G, PREFLIGHT, COV, PROV):
            assert os.path.isfile(s), s
        print("[SELFTEST] OK (scripts exist)")
        return
    if not (a.book and a.chapter_dir and (a.governance or a.skip_gates)):
        ap.error("--book/--chapter-dir 必填；非 --skip-gates 时 --governance 必填")

    # 2026-12-16 修复：支持 sA~sL 自定义分章与本地 _assemble.py；相对目录先转绝对，避免 cwd 二次拼接
    a.chapter_dir = os.path.abspath(a.chapter_dir)
    if not os.path.isdir(a.chapter_dir):
        ap.error("--chapter-dir 不存在：%s" % a.chapter_dir)
    chapters = sorted(c for c in glob.glob(os.path.join(a.chapter_dir, "*.md"))
                      if CHAPTER_RX.match(os.path.basename(c)))
    lint_extra = [] if a.lint_warn else ["--strict"]
    local_assemble = os.path.join(a.chapter_dir, "_assemble.py")
    tasks = []
    if not a.skip_gates:
        # 本地 _assemble.py 是直接 run(cfg) 的写活源脚本（非 --check-only 入口），预检绝不代跑
        if os.path.isfile(local_assemble):
            print("[i] 检测到本地 _assemble.py：预检不代跑组装，请单独执行", file=sys.stderr)
        if chapters:
            # 显式 --part：md_casebook_lint 单文件默认按成册模式跑，会误报 W02/W05
            tasks.append(("lint-分章", [sys.executable, LINT] + chapters + lint_extra + ["--part"]))
        else:
            print("[SKIP] lint-分章：分章目录无非 _ 分章源", file=sys.stderr)
        tasks += [
            ("lint-成册", [sys.executable, LINT, a.book, "--book"] + lint_extra),
            ("assemble", [sys.executable, ASSEMBLE, "--dir", ".", "--check-only", "--letters", a.letters,
                          "--governance-manifest", os.path.abspath(a.governance)]
             + (["--strategy-card", os.path.abspath(a.strategy_card)] if a.strategy_card else [])),
            ("governance", [sys.executable, GOV, "--manifest", a.governance, "--md", a.book]),
        ]
    tasks += [
        ("challenger-preflight", [sys.executable, PREFLIGHT, "--book", a.book, "--chapter-dir", a.chapter_dir, "--no-write"]
         + (["--w08-baseline", a.baseline_book] if a.baseline_book else [])),
        ("provenance", [sys.executable, PROV, "--book", a.book, "--no-write"]
         + (["--understanding-version", a.provenance_version] if a.provenance_version else [])),
    ]
    if a.baseline_book:
        tasks.append(("coverage-parity", [sys.executable, COV, "--baseline-book", a.baseline_book, "--new-book", a.book]
                      + (["--approved", a.approved] if a.approved else [])
                      + (["--required-tags", a.required_tags] if a.required_tags else [])
                      + (["--requirement", a.requirement] if a.requirement else [])))
    else:
        print("[SKIP] coverage-parity：未提供 --baseline-book（无上一版已签发册；新需求首版可跳过）", file=sys.stderr)
    if a.seed:
        tasks.append(("coverage-seed", [sys.executable, SEED, "--chapter-dir", a.chapter_dir, "--seed", a.seed]))
    if a.assertion_rules:
        tasks.append(("assertion-strength", [sys.executable, ASSERT, "--chapter-dir", a.chapter_dir, "--rules", a.assertion_rules]))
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
