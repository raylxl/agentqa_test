# -*- coding: utf-8 -*-
"""challenge_focus_gen.py — 轮N 焦点清单生成（2026-12-17 七菜单复盘·质疑段优化）

目的：轮2/轮3 仍全量读（2 全量+1 聚焦不降级），但把"轮1 改了什么、哪些 TC 变过、
上轮硬性项闭合到没有"做成一份机读定位清单，附在 A/B prompt 前，减少重复定位；
同时强制检查员逐条填写上轮硬性闭合表，避免"带未闭项进下一轮"。

用法：
  python -X utf8 challenge_focus_gen.py --prev-snap <上一轮快照目录> --chapter-dir <当前分章目录> \
      --out <焦点清单.md> [--round 轮2] [--report <上轮A报告.md> ...] [--rules <assertion_rules.json>]
      [--sample 0.1 --seed <n>]
  --prev-snap 省略时=当前目录（只出模板）；--rules 可选，用于列"规则库必查清单"。
  --sample/--seed 用于上轮硬性=0 的轮次（本轮 A/B 只读焦点清单＋diff 包＋抽样章；规则库与覆盖等价
  仍全量机检；每 3 轮强制全量，故轮3/轮6…不传 --sample）；抽样章数=ceil(章数×比例)，至少 1 章。
退出码：0 成功；2 输入错。
"""
import argparse
import glob
import hashlib
import io
import json
import math
import os
import random
import re
import sys
import tempfile
from contextlib import redirect_stdout

TC_HEAD = re.compile(r"(?m)^####\s+(?:~~)?(TC-[A-Za-z0-9-]+)(?:~~)?\s+.*$")
PRIO = re.compile(r"（(P[0-3])）")


def read(p):
    return io.open(p, encoding="utf-8-sig", errors="replace").read()


def parse_blocks(dirpath):
    """{tc_id: (file, title_line, block_text)}；block 从 TC 标题到下一个 TC 标题。"""
    out = {}
    for fp in sorted(glob.glob(os.path.join(dirpath, "*.md"))):
        bn = os.path.basename(fp)
        if bn.startswith("_") or bn.startswith("质疑") or "BRIEF" in bn or "报告" in bn:
            continue
        t = read(fp)
        ms = list(TC_HEAD.finditer(t))
        for i, m in enumerate(ms):
            end = ms[i + 1].start() if i + 1 < len(ms) else len(t)
            block = t[m.start():end]
            out[m.group(1)] = (bn, re.sub(r"^####\s+", "", m.group(0).strip()), re.sub(r"\s+", "", block))
    return out


def h(s):
    return hashlib.sha256(s.encode("utf-8", "replace")).hexdigest()[:12]


def prio_of(title):
    m = PRIO.search(title)
    return m.group(1) if m else "?"


def chapter_files(dirpath):
    out = []
    for fp in sorted(glob.glob(os.path.join(dirpath, "*.md"))):
        bn = os.path.basename(fp)
        if bn.startswith("_") or bn.startswith("质疑") or "BRIEF" in bn or "报告" in bn:
            continue
        out.append(bn)
    return out


def sample_chapters(dirpath, ratio, seed):
    """零硬性轮次抽样：按章均衡随机抽 ceil(章数×ratio) 章（≥1），同 seed 可复现。"""
    files = chapter_files(dirpath)
    if not files:
        return [], 0
    k = max(1, int(math.ceil(len(files) * ratio)))
    k = min(k, len(files))
    picked = sorted(random.Random(seed).sample(files, k))
    return picked, k


def selftest():
    tmp = tempfile.mkdtemp(prefix="focusgen_")
    prev = os.path.join(tmp, "prev")
    live = os.path.join(tmp, "live")
    os.makedirs(prev)
    os.makedirs(live)
    for i in range(1, 11):
        body = ("## 一、示例章（1 条）\n\n#### TC-C%d-01 示例（P1）\n\n"
                "| 列 | 内容 |\n| --- | --- |\n| 操作步骤 | 1. 执行动作 |\n"
                "| 预期结果 | 页面返回结果 |\n" % i)
        io.open(os.path.join(prev, "%02d_C%d.md" % (i, i)), "w", encoding="utf-8", newline="\n").write(body)
        io.open(os.path.join(live, "%02d_C%d.md" % (i, i)), "w", encoding="utf-8", newline="\n").write(body)
    # 改 1 章内容、加 1 章 → 新增 1 / 改动 1
    p1 = os.path.join(live, "01_C1.md")
    io.open(p1, "a", encoding="utf-8", newline="\n").write("\n> 改动\n")
    io.open(os.path.join(live, "11_C11.md"), "w", encoding="utf-8", newline="\n").write(
        "## 一、示例章（1 条）\n\n#### TC-C11-01 新增（P2）\n\n| 列 | 内容 |\n| --- | --- |\n"
        "| 预期结果 | 页面返回结果 |\n")
    out = os.path.join(tmp, "focus.md")
    reports = [os.path.join(tmp, "A.md"), os.path.join(tmp, "B.md")]
    for r in reports:
        io.open(r, "w", encoding="utf-8").write("# 门禁\n\n- 硬性 H=0\n")
    args = ["--prev-snap", prev, "--chapter-dir", live, "--out", out, "--round", "轮2",
            "--report", reports[0], "--report", reports[1]]
    buf = io.StringIO()
    with redirect_stdout(buf):
        rc = main(args)
    text = io.open(out, encoding="utf-8").read()
    ok1 = rc == 0 and "| 新增 TC | 1 |" in text and "| 内容改动 TC | 1 |" in text and "抽样章清单" not in text
    # 抽样 10%：11 章 → 2 章；同 seed 输出一致
    out2 = os.path.join(tmp, "focus2.md")
    with redirect_stdout(io.StringIO()):
        rc2 = main(args[:-2] + ["--out", out2, "--sample", "0.1", "--seed", "7"])
    text2 = io.open(out2, encoding="utf-8").read()
    joined = text2.split("## 八、抽样章清单")[-1] if "## 八、抽样章清单" in text2 else ""
    ok2 = rc2 == 0 and "抽样章数 2" in text2 and joined.count("| ") >= 2
    out3 = os.path.join(tmp, "focus3.md")
    with redirect_stdout(io.StringIO()):
        main(args[:-2] + ["--out", out3, "--sample", "0.1", "--seed", "7"])
    ok3 = io.open(out3, encoding="utf-8").read() == text2
    # 非法比例退出 2
    with redirect_stdout(io.StringIO()):
        rc4 = main(args[:-2] + ["--out", out, "--sample", "1.5"])
    cases = [("新增/改动计数", ok1), ("抽样 10% 章数=2", ok2), ("同 seed 可复现", ok3), ("非法比例退出 2", rc4 == 2)]
    bad = 0
    for name, ok in cases:
        print(("PASS " if ok else "FAIL ") + name)
        bad += 0 if ok else 1
    print("---- %d/%d 通过 ----" % (len(cases) - bad, len(cases)))
    return 0 if bad == 0 else 1


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--prev-snap", help="上一轮快照目录（snapshot_chapters 产出）")
    ap.add_argument("--chapter-dir", default=".", help="当前分章目录（活源）")
    ap.add_argument("--out", help="焦点清单输出路径（--selftest 时免填）")
    ap.add_argument("--round", default="轮N")
    ap.add_argument("--report", action="append", default=[], help="上一轮 A/B 报告（可多次）")
    ap.add_argument("--rules", help="断言规则 JSON（可选，列必查规则）")
    ap.add_argument("--sample", type=float, default=None,
                    help="零硬性轮次抽样比例（如 0.1=10%%；章数向上取整，至少 1 章）；不传=全量")
    ap.add_argument("--seed", type=int, default=0, help="抽样随机种子（记录到焦点清单，便于复现）")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.out:
        ap.error("--out 必填（或 --selftest）")
    if a.sample is not None and not (0 < a.sample <= 1):
        print("[ERROR] --sample 须在 (0,1] 之间：%s" % a.sample, file=sys.stderr)
        return 2
    if not os.path.isdir(a.chapter_dir):
        print("[ERROR] --chapter-dir 不存在", file=sys.stderr)
        return 2
    live = parse_blocks(a.chapter_dir)
    prev = parse_blocks(a.prev_snap) if a.prev_snap and os.path.isdir(a.prev_snap) else {}
    if a.prev_snap and not os.path.isdir(a.prev_snap):
        print("[ERROR] --prev-snap 不存在: %s" % a.prev_snap, file=sys.stderr)
        return 2
    base = prev if prev else live
    added = sorted(set(live) - set(base))
    removed = sorted(set(base) - set(live))
    changed = []
    for tc in sorted(set(live) & set(base)):
        if h(live[tc][2]) != h(base[tc][2]):
            changed.append(tc)
    # 优先级变化
    pr_chg = []
    for tc in sorted(set(live) & set(base)):
        p1, p2 = prio_of(base[tc][1]), prio_of(live[tc][1])
        if p1 != p2:
            pr_chg.append((tc, p1, p2))
    L = []
    L.append("# %s 焦点清单（%s → 当前）" % (a.round, "上一轮快照" if prev else "无快照"))
    L.append("")
    L.append("> 机生成：`challenge_focus_gen.py`。**本清单只作定位/闭合核对，不替代全量重推**——"
             "%s 仍须全量读快照原文（全量完整覆盖）。" % a.round)
    L.append("")
    L.append("## 一、改动概览")
    L.append("")
    L.append("| 项 | 数量 |")
    L.append("| --- | ---: |")
    L.append("| 当前 TC 总数 | %d |" % len(live))
    L.append("| 上一轮 TC 总数 | %d |" % len(base))
    L.append("| 新增 TC | %d |" % len(added))
    L.append("| 删除 TC | %d |" % len(removed))
    L.append("| 内容改动 TC | %d |" % len(changed))
    L.append("| 优先级改动 TC | %d |" % len(pr_chg))
    L.append("| 未改动 TC | %d |" % (len(set(live) & set(base)) - len(changed) - len(pr_chg)))
    L.append("")
    L.append("## 二、新增 TC（逐条必核）")
    L.append("")
    if added:
        L.append("| TC | 章 | 标题 | 优先级 |")
        L.append("| --- | --- | --- | --- |")
        for tc in added:
            fn, title, _ = live[tc]
            L.append("| %s | %s | %s | %s |" % (tc, fn, title.replace("|", "／")[:90], prio_of(title)))
    else:
        L.append("无")
    L.append("")
    L.append("## 三、内容改动 TC（逐条必核）")
    L.append("")
    if changed:
        L.append("| TC | 章 | 标题 | 优先级 |")
        L.append("| --- | --- | --- | --- |")
        for tc in changed:
            fn, title, _ = live[tc]
            L.append("| %s | %s | %s | %s |" % (tc, fn, title.replace("|", "／")[:90], prio_of(title)))
    else:
        L.append("无")
    L.append("")
    if pr_chg:
        L.append("## 四、优先级改动")
        L.append("")
        L.append("| TC | 原 | 新 |")
        L.append("| --- | --- | --- |")
        for tc, p1, p2 in pr_chg:
            L.append("| %s | %s | %s |" % (tc, p1, p2))
        L.append("")
    L.append("## 五、上一轮硬性项闭合表（检查员逐条填）")
    L.append("")
    if a.report:
        L.append("上轮报告：" + "、".join("`%s`" % os.path.basename(x) for x in a.report))
    else:
        L.append("（未提供 --report；请手工附上轮 A/B 报告路径）")
    L.append("")
    L.append("| # | 上轮来源 | TC | 硬性/告警 | 结论（已闭/未闭） | 证据（文件/行/原文） |")
    L.append("| ---: | --- | --- | --- | --- | --- |")
    L.append("| 1 |  |  |  |  |  |")
    L.append("")
    L.append("> 未闭项必须先修到闭合，再开始本轮全量复核；未闭不进下一轮。")
    L.append("")
    if a.rules and os.path.isfile(a.rules):
        try:
            d = json.load(io.open(a.rules, encoding="utf-8-sig"))
            rules = d.get("rules") if isinstance(d, dict) else d
            L.append("## 六、规则库必查（全量·来自 %s）" % os.path.basename(a.rules))
            L.append("")
            L.append("| 规则 | 级别 | 必须断言 pattern | 次数 | 说明 |")
            L.append("| --- | --- | --- | --- | --- |")
            for r in rules or []:
                n = r.get("min")
                cnt = "≥%s" % n if n is not None else ("≤%s" % r.get("max") if r.get("max") is not None else "-")
                L.append("| %s | %s | `%s` | %s | %s |" % (
                    r.get("id", ""), r.get("severity", ""), str(r.get("pattern", "")).replace("|", "\\|"),
                    cnt, str(r.get("desc", ""))[:70].replace("|", "／")))
            L.append("")
        except Exception as e:
            L.append("（规则库读取失败：%s）" % e)
            L.append("")
    L.append("## 七、说明")
    L.append("")
    L.append("- 轮2/轮3 仍全量读快照原文（不降级）；新增/改动 TC 100% 必须逐条复核，闭合表逐条填。")
    L.append("- 焦点清单只减少定位时间，不替代全量推导。")
    L.append("")
    if a.sample is not None:
        picked, k = sample_chapters(a.chapter_dir, a.sample, a.seed)
        L.append("## 八、抽样章清单（零硬性轮次）")
        L.append("")
        L.append("- 抽样比例：%g%%（--sample %g）；随机种子：`--seed %d`；章总数 %d；抽样章数 %d（向上取整，至少 1 章）"
                 % (a.sample * 100, a.sample, a.seed, len(chapter_files(a.chapter_dir)), k))
        L.append("- 本轮 A/B 只读：焦点清单＋diff 包（上轮修复清单/修复 diff）＋下列抽样章全文；"
                 "规则库与覆盖等价仍全量机检；A/B 双检不省。")
        L.append("- 每 3 轮强制一次全量（轮3/轮6…不抽样）；抽样只减阅读量，不降断言强度与溯源要求。")
        L.append("")
        L.append("| # | 抽样章文件 |")
        L.append("| ---: | --- |")
        for i, fn in enumerate(picked, 1):
            L.append("| %d | `%s` |" % (i, fn))
        L.append("")
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    io.open(a.out, "w", encoding="utf-8", newline="\n").write("\n".join(L) + "\n")
    print("焦点清单写入：%s（新增 %d / 改动 %d / 删除 %d / 优先级改动 %d%s）" % (
        a.out, len(added), len(changed), len(removed), len(pr_chg),
        "；抽样 %d 章 seed=%d" % (sample_chapters(a.chapter_dir, a.sample, a.seed)[1], a.seed)
        if a.sample is not None else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
