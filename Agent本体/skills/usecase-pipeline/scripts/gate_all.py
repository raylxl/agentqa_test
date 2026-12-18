# -*- coding: utf-8 -*-
"""gate_all.py — 用例册四道门禁并行跑（v1 2026-12-14）

解决：生成/修复收尾时 lint(分章)→lint(成册)→assemble→governance 串行执行（约 20~30 秒）。
并行跑四个独立只读校验，汇总结果；任一非零 → 退出码 1。门禁语义不变，仅并行化。

用法：
  python gate_all.py --book <成册.md> --chapter-dir <分章目录> --governance <治理.json> \
      [--strategy-card <BRIEF.md>] [--letters Q] [--historical-exempt]

分章目录里的本地 _assemble.py 是直接 run(cfg) 的写活源脚本，本脚本绝不代跑（只打印提示），请单独执行。
"""
import argparse, concurrent.futures as cf, glob, io, os, re, subprocess, sys

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
SKILLS_ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))   # Agent本体/skills
LINT = os.path.join(SKILLS_ROOT, "usecase-generator", "scripts", "md_casebook_lint.py")
ASSEMBLE = os.path.join(HERE, "assemble.py")
GOV = os.path.join(HERE, "governance_manifest.py")
# 分章命名白名单：s<字母或数字>_（sA~sL / s0 公共前置 / sW、sZ 等）或 NN_。放分章目录里的 README.md 等非分章 md
# 被当单文件成册模式 lint 会误报 W05，故必须白名单过滤而不是只排 _ 前缀
CHAPTER_RX = re.compile(r"^(s[0-9A-Z]|\d\d)_")


def run(name, cmd, cwd=None):
    # 子进程锁 UTF-8：不依赖机器级 PYTHONUTF8，否则非中文代码页下输出按 cp936 编码、这里按 utf-8 解成乱码
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, "PYTHONUTF8": "1"})
    tail = (p.stdout or "").strip().splitlines()
    summary = tail[-1] if tail else (p.stderr or "").strip().splitlines()[-1:] or ""
    if isinstance(summary, list):
        summary = summary[-1] if summary else ""
    return name, p.returncode, summary, p.stdout or p.stderr or ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book", required=True, help="成册 md 路径（lint 成册 + governance 的输入）")
    ap.add_argument("--chapter-dir", required=True, help="分章目录（只收 s<字母或数字>_ / NN_ 命名的 md）")
    ap.add_argument("--governance", required=True, help="治理清单 json（assemble 与 governance 的输入）")
    ap.add_argument("--strategy-card")
    ap.add_argument("--letters", default=None, help="拍板编号首字母集；不传时按 Q 并告警（assemble 自身默认 FMN，必须显式对齐）")
    ap.add_argument("--historical-exempt", action="store_true")
    ap.add_argument("--lint-warn", action="store_true", help="规范级只提醒（存量册重装用；透传给 md_casebook_lint）")
    ap.add_argument("--json", action="store_true", help="输出机器可读 JSON 结果")
    a = ap.parse_args()
    if not a.letters:
        a.letters = "Q"
        print("[WARN] 未传 --letters，按 Q 处理；新需求请显式传拍板字母集（勿与 assemble 默认 FMN 混用）")

    # 2026-12-16 修复：chapter-dir 为相对路径时，assemble 以该目录为 cwd 会把相对路径再拼一次
    a.chapter_dir = os.path.abspath(a.chapter_dir)
    lint_extra = [] if a.lint_warn else ["--strict"]
    chapters = sorted(c for c in glob.glob(os.path.join(a.chapter_dir, "*.md"))
                      if CHAPTER_RX.match(os.path.basename(c)))
    if not chapters:
        sys.exit("[ERROR] 分章目录无非 _ 分章源：%s" % a.chapter_dir)

    # 本地 _assemble.py 是直接 run(cfg) 的写活源脚本（非 --check-only 入口），绝不代跑
    local_assemble = os.path.join(a.chapter_dir, "_assemble.py")
    if os.path.isfile(local_assemble):
        print("[i] 检测到本地 _assemble.py：本门禁不代跑组装，请单独执行")
    assemble_cmd = ([sys.executable, ASSEMBLE, "--dir", ".", "--check-only", "--letters", a.letters,
                     "--governance-manifest", os.path.abspath(a.governance)]
                    + (["--strategy-card", os.path.abspath(a.strategy_card)] if a.strategy_card else [])
                    + (["--historical-exempt"] if a.historical_exempt else []))

    tasks = [
        # 显式 --part：md_casebook_lint 单文件默认按成册模式跑，会误报 W02/W05
        ("lint-分章", [sys.executable, LINT] + chapters + lint_extra + ["--part"]),
        ("lint-成册", [sys.executable, LINT, a.book, "--book"] + lint_extra),
        ("assemble", assemble_cmd),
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
