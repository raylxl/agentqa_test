# -*- coding: utf-8 -*-
"""confirmlist_check.py — 《待产品确认清单》机检（交付物规范 §18.5.6，2026-12-10 立）

只管三条硬校验（其余人工复核）：
  ① [红] Q 编号连续：从 Q1 起无跳号、无重号
  ② [红] 文首计数＝表内实际：头注「P0（N 项）／P1（N 项）／P2（N 项）」与明细表实际行数一致
  ③ [红] 每条 Q 必带原文位置：原文位置列非空，且不能是「需求里没写清」这类无坐标表述
  ④ [黄] 文首没写优先级计数；[黄] 缺「待答复汇总表」节；[黄] 明细表没有「原文位置」列

用法：
  python -X utf8 confirmlist_check.py "<清单md>" [--quiet]
  python -X utf8 confirmlist_check.py --selftest
退出码：0＝全绿可提交；1＝有黄项（可提交但须人工确认）；2＝有红项（禁提交）

出处：2026-12-09 货量考核政策清单，文首写「P0（7 项）」而明细表实为 8 项（多 Q17）——
第②条就是为这条坑立的。
"""
import argparse
import io
import re
import sys
import tempfile
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

QRE = re.compile(r"^([A-Za-z])(\d+)$")   # 编号体系允许 Q/N/M/F（规范 §18.5.5 未限定字母）
HDR_COUNT_RE = re.compile(r"P([012])\s*[（(]\s*(\d+)\s*项")


def parse_tables(text):
    """→ 表列表；每表＝{"header": [...], "rows": [[...], ...]}（跳过分隔行）"""
    lines = text.split("\n")
    tables, i = [], 0
    while i < len(lines):
        ln = lines[i].strip()
        if ln.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:|-]+\|$", lines[i + 1].strip()):
            header = [c.strip() for c in ln.strip("|").split("|")]
            rows, j = [], i + 2
            while j < len(lines) and lines[j].strip().startswith("|"):
                cells = [c.strip() for c in lines[j].strip().strip("|").split("|")]
                if not re.match(r"^[\s:|-]+$", lines[j].strip().strip("|")):
                    rows.append(cells)
                j += 1
            tables.append({"header": header, "rows": rows})
            i = j
            continue
        i += 1
    return tables


def col(header, *names):
    for idx, h in enumerate(header):
        if any(n in h for n in names):
            return idx
    return None


def check_text(text):
    red, yellow = [], []
    tables = parse_tables(text)

    # 定位明细表：含「优先级」且行里有 Q 编号的表（总览表/明细表都可能命中，按 Q 去重取首现）
    per_q = {}          # Q编号 → 优先级
    pos_of = {}         # Q编号 → 原文位置
    has_pos_col = False
    for t in tables:
        ci_q = col(t["header"], "编号")
        ci_p = col(t["header"], "优先级")
        ci_pos = col(t["header"], "原文位置", "原文")
        if ci_q is None or ci_p is None:
            continue
        if ci_pos is not None:
            has_pos_col = True
        for r in t["rows"]:
            if ci_q >= len(r) or ci_p >= len(r):
                continue
            q = r[ci_q].strip()
            p = r[ci_p].strip().upper()
            if not QRE.match(q) or not re.match(r"^P[012]$", p):
                continue
            if q not in per_q:
                per_q[q] = p
                pos_of[q] = r[ci_pos].strip() if (ci_pos is not None and ci_pos < len(r)) else ""

    if not per_q:
        red.append("明细表里找不到任何「Q编号 + 优先级」行——骨架或表头不合 §18.5.4")
        return red, yellow

    # ① 编号连续
    by_prefix = {}
    for q in per_q:
        mm = QRE.match(q)
        by_prefix.setdefault(mm.group(1), []).append(int(mm.group(2)))
    for pre, ns in by_prefix.items():
        ns = sorted(ns)
        exp = list(range(1, len(ns) + 1))
        if ns != exp:
            dup = [n for n in set(ns) if ns.count(n) > 1]
            gap = [n for n in exp if n not in ns]
            detail = []
            if gap:
                detail.append("跳号 " + ",".join("%s%d" % (pre, n) for n in gap))
            if dup:
                detail.append("重号 " + ",".join("%s%d" % (pre, n) for n in dup))
            red.append("%s 体系编号不连续：%s" % (pre, "；".join(detail) or "须从 %s1 起" % pre))
    if False:
        dup = [n for n in set(nums) if nums.count(n) > 1]
        gap = [n for n in expect if n not in nums]
        detail = []
        if gap:
            detail.append("跳号 " + ",".join("Q%d" % n for n in gap))
        if dup:
            detail.append("重号 " + ",".join("Q%d" % n for n in dup))
        red.append("Q 编号不连续：" + ("；".join(detail) or "编号从 Q%d 起（须从 Q1 起）" % nums[0]))

    # ② 文首计数 vs 表内实际
    head_zone = "\n".join(text.split("\n")[:40])
    declared = {m.group(1): int(m.group(2)) for m in HDR_COUNT_RE.finditer(head_zone)}
    actual = {k: sum(1 for v in per_q.values() if v == "P" + k) for k in "012"}
    if not declared:
        yellow.append("文首没写优先级计数（应写「P0（N 项）／P1（N 项）／P2（N 项）」）")
    else:
        for k in "012":
            if k in declared and declared[k] != actual[k]:
                red.append("P%s 计数不一致：文首写 %d 项，明细表实际 %d 项"
                           % (k, declared[k], actual[k]))

    # ③ 每条 Q 有原文位置
    if not has_pos_col:
        yellow.append("明细表缺「原文位置」列（§18.5.4 要求列出）")
    else:
        bad = [q for q, p in pos_of.items() if not p or re.search(r"没写清|未写明|不明确|无$", p)]
        if bad:
            red.append("以下 Q 缺可定位的原文位置：" + "、".join(sorted(bad, key=lambda x: int(x[1:]))))

    # ④ 汇总表（标题可能写成「待答复汇总表」或「答复汇总表／8.1 汇总」，认"汇总"即可）
    if "汇总表" not in text:
        yellow.append("缺「待答复汇总表」节（§18.5.4-④）")
    return red, yellow


def report(path):
    p = Path(path)
    if not p.is_file():
        print("[RED] 文件不存在：%s" % p)
        return 2
    text = io.open(str(p), encoding="utf-8", errors="replace").read()
    red, yellow = check_text(text)
    print("[check] %s" % p.name)
    for r in red:
        print("  RED  " + r)
    for y in yellow:
        print("  WARN " + y)
    if not red and not yellow:
        print("  OK   三条硬校验全过")
    code = 2 if red else (1 if yellow else 0)
    print("结论：[%s] 红 %d / 黄 %d（0=可提交／1=黄项须人工确认／2=禁提交）"
          % ("RED" if red else ("YELLOW" if yellow else "GREEN"), len(red), len(yellow)))
    return code


GOOD = """# 示例 待产品确认清单

> P0（2 项）：不答复无法开写用例。
> P1（1 项）：影响断言与边界。

| 编号 | 优先级 | 主题 | 原文位置 | 代码核实结论 |
| --- | --- | --- | --- | --- |
| Q1 | P0 | 重复性校验是否含维度 | 优化点一 / 1、基本信息 | 不含维度 |
| Q2 | P0 | 区间重叠判定 | 优化点一 示例第 2 行 | 任意重叠 |
| Q3 | P1 | 状态枚举 | §二 判定规则 | 0/2/1/-1 |

## 五、待答复汇总表

| 编号 | 责任人 | 期望答复日期 |
| --- | --- | --- |
| Q1 | 产品 | 12-12 |
"""

MISMATCH = GOOD.replace("P0（2 项）", "P0（1 项）")
GAP = GOOD.replace("| Q3 | P1 |", "| Q4 | P1 |")
NOPOS = GOOD.replace("| 优化点一 示例第 2 行 |", "| 需求里没写清 |")


def selftest():
    ok = True

    def eq(name, got, exp):
        nonlocal ok
        good = got == exp
        ok = ok and good
        print("  %s %s：%r" % ("✓" if good else "✗", name, got) + ("" if good else "（应为 %r）" % (exp,)))

    tmp = Path(tempfile.mkdtemp(prefix="cl_check_"))
    cases = [("规范样例", GOOD, 0), ("计数不一致", MISMATCH, 2),
             ("编号跳号", GAP, 2), ("原文位置空", NOPOS, 2)]
    for name, txt, exp in cases:
        f = tmp / ("%s.md" % name)
        f.write_text(txt, encoding="utf-8")
        print("[case] %s" % name)
        eq(name + "·退出码", report(str(f)), exp)
    import shutil
    shutil.rmtree(tmp, ignore_errors=True)
    print("[%s] confirmlist_check selftest %s" % ("GREEN" if ok else "RED", "全过" if ok else "有失败项"))
    return 0 if ok else 1


def main(argv=None):
    ap = argparse.ArgumentParser(description="《待产品确认清单》机检（交付物规范 §18.5）")
    ap.add_argument("path", nargs="?", help="清单 md 路径")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.path:
        ap.print_help()
        return 2
    return report(a.path)


if __name__ == "__main__":
    sys.exit(main())
