# -*- coding: utf-8 -*-
"""precheck.py — 门禁前预检统一入口（v3 2026-12-16·只报不改）

一次跑：lint(分章) / lint(成册) / assemble --check-only / governance / challenger_preflight / coverage_parity / anchor_check / R3_scan
        / fix_regress（修复回归包：BOM/四格编号/预期跨引用/机制括号/章节计数/导出列/政策键）
        / policy_key_scan（跨章造数政策键冲突；预检内以 --warn-only 信息位运行）/ version_module_check（优化需求版本模块归属校验，条件门）。
全部为只读脚本；任一非零 → 退出码 1。**预检不替代门禁 A/B**，只减少修复轮次。
门数：满配 17 道 = 基础 14 道 + 条件 3 道；基础 14 = 四道门禁 + 10 内容门（challenger-preflight/provenance/risk-id-align/anchor/R3/fix-regress/policy-key/amount-audit/r3-group/coverage-parity；不传 --baseline-book 时 coverage-parity 跳过实跑 13 道）；条件 3 = coverage-seed（传 --seed 时）/ assertion-strength（传 --assertion-rules 时）/ version-module（传 --version-manifest 或分章目录存在 `_版本归属.json` 时）。声明常量 FULL_GATE_COUNT 供 skill_lint 对账。
risk-id-align（2026-12-18 增）：用例「判断依据」里的 risk_id 与治理 `tc_risk_map` 双向对齐——引用了未登记编号、或治理映射了本章 TC 却未在用例里引用，都算硬性；风险编号正则从治理值学（不写死版本号）。同门兼查 `L<行号>` 引用的源文件行数越界（源文件能解析就硬性，解析不到只提醒）。
--skip-gates 只跳过 lint 分章 / lint 成册 / assemble / governance 四道，内容门照跑。
分章目录里的本地 _assemble.py 不会被预检代跑（它会写活源成册），请单独执行。

用法：
  python precheck.py --book <成册.md> --chapter-dir <分章目录> --governance <治理.json> \
      [--pre <_PRE.md>] [--understanding <理解说明.md>] [--base-data <基础信息.md>] \
      [--letters Q] [--strategy-card <BRIEF.md>] [--skip-gates] [--json]
  python precheck.py --selftest
"""
import argparse, concurrent.futures as cf, glob, io, json, os, re, subprocess, sys

FULL_GATE_COUNT = 17  # 满配门数（基础 14 + 条件 coverage-seed/assertion-strength/version-module 3）；skill_lint 对账以此为准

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
VMC = os.path.join(HERE, "version_module_check.py")
# 分章命名白名单：s<字母或数字>_（sA~sL / s0 公共前置 / sW、sZ 等）或 NN_。放分章目录里的 README.md 等非分章 md
# 被当单文件成册模式 lint 会误报 W05，故必须白名单过滤而不是只排 _ 前缀
CHAPTER_RX = re.compile(r"^(s[0-9A-Z]|\d\d)_")


def read(p):
    return io.open(p, encoding="utf-8", errors="replace").read()


def run(name, cmd, cwd=None):
    # 子进程锁 UTF-8：不依赖机器级 PYTHONUTF8，否则非中文代码页下输出按 cp936 编码、这里按 utf-8 解成乱码
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, "PYTHONUTF8": "1"})
    tail = (p.stdout or "").strip().splitlines()
    summary = tail[-1] if tail else ((p.stderr or "").strip().splitlines() or [""])[-1]
    return name, p.returncode, summary, (p.stdout or "") + (p.stderr or "")

# --- risk-id-align（2026-12-18）------------------------------------------------
# 双向对齐：用例判断依据里的 risk_id ↔ 治理 tc_risk_map。任一方向缺失都硬性——实测二轮返工
# 大量来自"用例写了风险但治理没登记"和"治理登记了风险但用例没写依据"。
SRC_KEY = (("理解说明", "understanding"), ("需求原文", "requirement"), ("域标准", "domain_std"),
           ("清单", "checklist"))
LINE_REF_RX = re.compile(r"(?<![A-Za-z0-9])L(\d+)(?![\d])")


def _risk_rx(ids):
    """从治理风险编号学正则（R-12.24-03 → R-\\d+\\.\\d+-\\d+），不写死版本段。"""
    ids = sorted({i for i in ids if i})
    if not ids:
        return None
    skel = re.sub(r"\d+", "\x00", ids[0])
    pat = "".join(r"\d+" if ch == "\x00" else re.escape(ch) for ch in skel)
    rx = re.compile(r"(?<![A-Za-z0-9])" + pat + r"(?![0-9])")
    if all((rx.match(i) or [None])[0] == i for i in ids):
        return rx
    return re.compile(r"(?<![A-Za-z0-9])(?:" + "|".join(re.escape(x) for x in ids) + r")(?![0-9])")


def risk_id_align(book, chapter_dir, governance, understanding=None):
    """返回 (rc, 输出行列表)。rc 1=有硬性；2=输入缺失。"""
    if not (chapter_dir and governance):
        return 2, ["[SKIP] risk-id-align：缺 --chapter-dir 或 --governance"]
    if not os.path.isfile(governance):
        return 2, ["[ERROR] 治理 JSON 不存在：%s" % governance]
    try:
        g = json.load(io.open(governance, encoding="utf-8-sig"))
    except Exception as e:
        return 2, ["[ERROR] 治理 JSON 解析失败：%s：%s" % (governance, e)]
    risks = [r for r in (g.get("risks") or []) if r.get("risk_id")]
    ids = {r["risk_id"] for r in risks}
    rx = _risk_rx(ids)
    if not rx:
        return 0, ["[SKIP] risk-id-align：治理 risks[] 无 risk_id（无可对齐对象）"]
    tc_map = g.get("tc_risk_map") or {}
    try:
        from challenger_preflight import iter_tcs
    except Exception as e:
        return 2, ["[ERROR] 无法导入 challenger_preflight.iter_tcs：%s" % e]
    chapters = sorted(c for c in glob.glob(os.path.join(chapter_dir, "*.md"))
                      if CHAPTER_RX.match(os.path.basename(c)))
    if not chapters:
        return 2, ["[ERROR] 分章目录无非 _ 分章 md：%s" % chapter_dir]

    # 行号引用要核源文件行数：源文件路径复用 gen_fingerprint 的解析（BRIEF/定位结论 反引号路径）
    src_paths = {}
    try:
        from gen_fingerprint import resolve_inputs
        src_paths = dict(resolve_inputs(chapter_dir)["paths"])
    except Exception:
        pass
    if understanding and os.path.isfile(understanding):
        src_paths.setdefault("understanding", understanding)
    src_lines = {}
    for role, p in src_paths.items():
        try:
            src_lines[role] = len(read(p).splitlines())
        except Exception:
            pass

    hard, warn = [], []
    seen_tc = 0
    for ch in chapters:
        name = os.path.basename(ch)
        text = read(ch)
        tcs = list(iter_tcs(text))
        seen_tc += len(tcs)
        if not tcs:
            for rid in sorted(set(rx.findall(text))):
                if rid not in ids:
                    hard.append("%s：引用了治理未登记的风险 %s" % (name, rid))
        covered = set()
        for tc in tcs:
            tid, block = tc["id"], tc["block"]
            refs = set(rx.findall(block))
            mapped = set(tc_map.get(tid) or [])
            covered |= refs
            for rid in sorted(refs - mapped):
                # 用例正文提到 map 外的已登记风险＝该书"覆盖风险行挂支撑风险"的通行写法，只提醒不拦；
                # 引用治理里根本没有的编号才是错（旧编号/笔误/幻觉），硬拦。
                if rid in ids:
                    warn.append("%s L%d %s：正文提到 %s，但治理未映射给该 TC" % (name, tc["line"], tid, rid))
                else:
                    hard.append("%s L%d %s：判断依据引用 %s（治理未登记）" % (name, tc["line"], tid, rid))
            for rid in sorted(mapped - refs):
                hard.append("%s L%d %s：治理映射 %s 但用例未引用" % (name, tc["line"], tid, rid))
            if tid not in tc_map:
                warn.append("%s %s：治理 tc_risk_map 无该 TC 条目" % (name, tid))
        # 章头/章末（TC 块外）引用的风险编号也要登记
        outside = text
        for tc in tcs:
            outside = outside.replace(tc["block"], "")
        for rid in sorted(set(rx.findall(outside)) - ids):
            hard.append("%s：章正文引用了治理未登记的风险 %s" % (name, rid))
        # L<行号> 引用越界
        for i, line in enumerate(text.splitlines(), 1):
            for m in LINE_REF_RX.finditer(line):
                head = line[:m.start()]
                best, role = -1, None
                for kw, r in SRC_KEY:
                    pos = head.rfind(kw)
                    if pos > best:
                        best, role = pos, r
                if not role or role not in src_lines:
                    warn.append("%s L%d：行号引用 `L%s` 未解析到源文件（回源核）" % (name, i, m.group(1)))
                    continue
                n = int(m.group(1))
                if n > src_lines[role]:
                    hard.append("%s L%d：引用 %s L%d 超出该文件 %d 行"
                                % (name, i, os.path.basename(src_paths[role]), n, src_lines[role]))
    head = "risk_id 已登记 %d 个 / 覆盖 TC %d 个；硬性 %d、提醒 %d" % (len(ids), seen_tc, len(hard), len(warn))
    out = [head] + ["  [硬性] " + h for h in hard[:40]] + ["  [提醒] " + w for w in warn[:20]]
    if len(hard) > 40:
        out.append("  …硬性另有 %d 条" % (len(hard) - 40))
    return (1 if hard else 0), out

def selftest():
    import tempfile
    for s in (LINT, ASSEMBLE, GOV, ANCHOR, R3, FIXREG, PKS, AMT, R3G, PREFLIGHT, COV, PROV,
              SEED, ASSERT, VMC):
        assert os.path.isfile(s), s
    import shutil
    root = tempfile.mkdtemp(prefix="precheck_selftest_")
    ok = True
    try:
        d = os.path.join(root, "line")
        os.makedirs(d)
        req = os.path.join(root, "某需求_v8.md")
        io.open(req, "w", encoding="utf-8").write("# 需求\n" + "原文行\n" * 9)
        io.open(os.path.join(d, "_BRIEF.md"), "w", encoding="utf-8").write(
            "# BRIEF\n\n> 需求原文：`%s`\n" % req)
        gov = os.path.join(d, "_治理.json")
        io.open(gov, "w", encoding="utf-8").write(json.dumps({
            "risks": [{"risk_id": "R-12.24-01", "level": "P0", "description": "a"},
                      {"risk_id": "R-12.24-02", "level": "P1", "description": "b"}],
            "tc_risk_map": {"TC-TITLE-01": ["R-12.24-01"]}}, ensure_ascii=False))
        ch = os.path.join(d, "05_TITLE_标题.md")
        body = ("## 五、标题\n\n#### TC-TITLE-01 标题展示（P0）\n"
                "| 判断依据 | risk_id：%s（需求原文 L5） |\n")

        def run():
            return subprocess.run([sys.executable, "-X", "utf8", __file__, "--internal-risk-id-align",
                                   "--book", os.path.join(d, "x.md"), "--chapter-dir", d,
                                   "--governance", gov],
                                  capture_output=True, text=True, encoding="utf-8", errors="replace")

        def case(desc, rid, want, extra=""):
            nonlocal ok
            io.open(ch, "w", encoding="utf-8").write(body % rid + extra)
            p = run()
            good = (p.returncode == want)
            ok &= good
            print("[%s] %s → rc=%d（期望 %d）" % ("OK  " if good else "FAIL", desc, p.returncode, want))
            return p

        case("对齐干净", "R-12.24-01", 0)
        p = case("引用未登记编号", "R-12.24-99", 1)
        ok &= "治理未登记" in p.stdout
        p = case("治理映射未引用", "R-12.24-02", 1)
        ok &= "未引用" in p.stdout
        p = case("行号越界", "R-12.24-01", 1,
                 extra="| 测试方法 | 按需求原文 L999 照录 |\n")
        ok &= "超出该文件" in p.stdout

        io.open(gov, "w", encoding="utf-8").write(json.dumps({
            "risks": [{"risk_id": "R-12.24-01", "level": "P0", "description": "a"},
                      {"risk_id": "R-12.24-02", "level": "P1", "description": "b"}],
            "tc_risk_map": {"TC-TITLE-01": ["R-12.24-01"]}}, ensure_ascii=False))
        p = case("正文提到 map 外已登记风险（只提醒）", "R-12.24-02", 0,
                 extra="| 前置条件 | 关联 R-12.24-01 |\n")
        ok &= "提醒" in p.stdout

        p = subprocess.run([sys.executable, "-X", "utf8", __file__, "--internal-risk-id-align",
                            "--chapter-dir", d, "--governance", os.path.join(d, "无.json")],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        ok &= (p.returncode == 2)
        print("[%s] 治理 JSON 缺失 → rc=%d（期望 2）" % ("OK  " if p.returncode == 2 else "FAIL", p.returncode))
        print("[SELFTEST]", "OK" if ok else "FAIL")
        return 0 if ok else 1
    finally:
        shutil.rmtree(root, ignore_errors=True)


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
    ap.add_argument("--assertion-rules", help="断言强度规则 JSON；提供则跑断言强度检查（条件门）")
    ap.add_argument("--version-manifest", help="优化需求版本归属清单 _版本归属.json；不传则自动探测分章目录下 _版本归属.json（条件门）")
    ap.add_argument("--skip-gates", action="store_true", help="跳过 lint 分章/lint 成册/assemble/governance 四项，仍跑内容门 9 项")
    ap.add_argument("--lint-warn", action="store_true", help="规范级只提醒（存量册重装用）")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--internal-risk-id-align", action="store_true",
                    help="内部入口：只跑 risk-id-align 门（tasks 子进程用）")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if a.internal_risk_id_align:
        rc, out = risk_id_align(a.book, os.path.abspath(a.chapter_dir) if a.chapter_dir else None,
                                a.governance, a.understanding)
        for line in out:
            print(line)
        sys.exit(rc)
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
    if a.governance:
        tasks.append(("risk-id-align", [sys.executable, os.path.abspath(__file__), "--internal-risk-id-align",
                                        "--book", a.book, "--chapter-dir", a.chapter_dir,
                                        "--governance", os.path.abspath(a.governance)]
                      + (["--understanding", os.path.abspath(a.understanding)] if a.understanding else [])))
    else:
        print("[SKIP] risk-id-align：未提供 --governance（无风险登记可对齐）", file=sys.stderr)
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
    v_manifest = a.version_manifest or os.path.join(a.chapter_dir, "_版本归属.json")
    if os.path.isfile(v_manifest):
        tasks.append(("version-module", [sys.executable, VMC, "--book", a.book, "--chapter-dir", a.chapter_dir,
                                         "--manifest", os.path.abspath(v_manifest)]))
    else:
        print("[SKIP] version-module：未提供 --version-manifest 且分章目录无 _版本归属.json（非优化需求版本模块册）", file=sys.stderr)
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
