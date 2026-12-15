# -*- coding: utf-8 -*-
"""confirmlist_check.py — 《待产品确认清单》机检（交付物规范 §18.5.6，2026-12-10 立）

只管四条硬校验（其余人工复核）：
  ① [红] Q 编号连续：从 Q1 起无跳号、无重号
  ② [红] 文首计数＝表内实际：头注「P0（N 项）／P1（N 项）／P2（N 项）」与明细表实际行数一致
  ③ [红] 每条 Q 必带原文位置：原文位置列非空，且不能是「需求里没写清」这类无坐标表述
  ④ [红] 范围/排期类问题与「代码未实现」依据禁入：Q 只能问需求原文的歧义/空白/矛盾，
     「是否纳入本轮／何时上线／上线节奏／过渡策略／是否分批／是否与某功能同批／代码未实现所以不做／
     当前未开发（三仓均无）」等一律红；已撤回/作废的 Q（段内【撤回/【作废 标记）豁免
     （§18.5.4：新需求默认属本轮范围；代码库只用于检索事实，不作做不做的判断）
     2026-12-15 加固：上线节奏/过渡策略/未上线期、未开发/三仓均无 两类同族漏网（Q5 实证）。
  [黄] 文首没写优先级计数；缺「待答复汇总表」节；明细表没有「原文位置」列；
       总览表末列写成「代码核实结论」（应为「需求缺口」）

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

# ④ 范围/排期类问题禁入（§18.5.4）
SCOPE_RE = re.compile(
    r"是否纳入本轮|是否本期上线|本期是否上线|是否排期|后续排期|何时上线|上线时间|"
    r"是否与.{0,16}同批|做不做|是否要做|要不要做|"
    r"本轮.{0,8}(做|测|实施)不(做|测|实施)|"
    r"上线节奏|上线策略|过渡策略|是否分批|分批上线|整体上线|本期只做|首期只做|"
    r"是否先做|先做.{0,8}(再|后)做|何时(开发|上线|排期)|上线前|未上线期|未上线"
)
# ④ 代码/系统实现现状不得作为问题依据（代码库只用于检索事实）
CODE_RE = re.compile(
    r"(代码|系统|财务仓|caiwu|仓库|三仓|代码库|开发).{0,28}(未|没有|尚未|还未|均无)(开发|实现|落地|上线|找到实现)|"
    r"(未|没有|尚未|还未)(实现|落地|开发).{0,28}(所以|因此|故).{0,16}(不做|不测|不纳入|删掉|去掉)|"
    r"当前(代码|系统)(没有|未)|代码未落|当前未开发|三仓.{0,8}(均)?无"
)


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

    # ④ 范围/排期类问题 + 代码实现依据禁入（§18.5.4）
    # 已撤回/作废的 Q（保留历史但不再是待答复项）豁免扫描：以 Q 段内【撤回/【作废 标记为准
    withdrawn = set()
    for mm in re.finditer(r"(?ms)^#{3,4}\s*([A-Za-z]\d+)\b.*?(?=^#{2,4}\s|\Z)", text):
        if re.search(r"【(撤回|作废)", mm.group(0)):
            withdrawn.add(mm.group(1))
    banned = []  # (Q编号, 命中短语, 类型)
    for t in tables:
        ci_q = col(t["header"], "编号")
        ci_p = col(t["header"], "优先级")
        if ci_q is None or ci_p is None:
            continue
        ci_topic = col(t["header"], "主题", "问题")
        ci_gap = col(t["header"], "需求缺口", "缺口")
        if any("代码核实" in h for h in t["header"]):
            yellow.append("总览表末列应为「需求缺口」，不得写「代码核实结论」（§18.5.4；代码只作实现参考）")
        for r in t["rows"]:
            if ci_q >= len(r) or ci_p >= len(r):
                continue
            q = r[ci_q].strip()
            if not QRE.match(q) or not re.match(r"^P[012]$", r[ci_p].strip().upper()):
                continue
            if q in withdrawn:
                continue
            cells = []
            for ci in (ci_topic, ci_gap):
                if ci is not None and ci < len(r):
                    cells.append(r[ci])
            blob = "；".join(cells)
            for rx, kind in ((SCOPE_RE, "范围/排期"), (CODE_RE, "代码依据")):
                mm = rx.search(blob)
                if mm:
                    banned.append((q, mm.group(0), kind))
    for mm in re.finditer(r"(?ms)^#{3,4}\s*([A-Za-z]\d+)\b.*?(?=^#{2,4}\s|\Z)", text):
        q, block = mm.group(1), mm.group(0)
        if q in withdrawn:
            continue
        for rx, kind in ((SCOPE_RE, "范围/排期"), (CODE_RE, "代码依据")):
            hit = rx.search(block)
            if hit:
                banned.append((q, hit.group(0), kind))
    if banned:
        seen = set()
        scope_qs, code_qs = [], []
        for q, phrase, kind in banned:
            key = (q, kind)
            if key in seen:
                continue
            seen.add(key)
            item = "%s（“%s”）" % (q, phrase)
            (scope_qs if kind == "范围/排期" else code_qs).append(item)
        if scope_qs:
            red.append("范围/排期类问题禁入（§18.5.4）：" + "、".join(scope_qs) +
                       "——需求熟悉阶段默认按原文全量理解并设计用例，不问‘做不做/何时上线/是否同批’")
        if code_qs:
            red.append("代码/系统实现现状不得作为问题依据（§18.5.4）：" + "、".join(code_qs) +
                       "——代码库只用于检索事实（菜单/库表/接口/引用方/字段），问题只来自原文歧义/空白/矛盾")

    # ⑤ 汇总表（标题可能写成「待答复汇总表」或「答复汇总表／8.1 汇总」，认"汇总"即可）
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
        print("  OK   四条硬校验全过")
    code = 2 if red else (1 if yellow else 0)
    print("结论：[%s] 红 %d / 黄 %d（0=可提交／1=黄项须人工确认／2=禁提交）"
          % ("RED" if red else ("YELLOW" if yellow else "GREEN"), len(red), len(yellow)))
    return code


GOOD = """# 示例 待产品确认清单

> P0（2 项）：不答复无法开写用例。
> P1（1 项）：影响断言与边界。

| 编号 | 优先级 | 主题 | 原文位置 | 需求缺口 |
| --- | --- | --- | --- | --- |
| Q1 | P0 | 重复性校验是否含维度 | 优化点一 / 1、基本信息 | 原文未写是否含维度 |
| Q2 | P0 | 区间重叠判定 | 优化点一 示例第 2 行 | 原文未写首尾相接是否算重叠 |
| Q3 | P1 | 状态枚举 | §二 判定规则 | 原文未列全状态取值 |

## 五、待答复汇总表

| 编号 | 责任人 | 期望答复日期 |
| --- | --- | --- |
| Q1 | 产品 | 12-12 |
"""

MISMATCH = GOOD.replace("P0（2 项）", "P0（1 项）")
GAP = GOOD.replace("| Q3 | P1 |", "| Q4 | P1 |")
NOPOS = GOOD.replace("| 优化点一 示例第 2 行 |", "| 需求里没写清 |")
SCOPE_BAD = GOOD.replace("| Q3 | P1 | 状态枚举 | §二 判定规则 | 原文未列全状态取值 |",
                         "| Q3 | P1 | 到期提醒是否纳入本轮 | §二 判定规则 | 原文未写是否本期上线 |")
SCOPE_BAD2 = GOOD.replace("| Q3 | P1 | 状态枚举 | §二 判定规则 | 原文未列全状态取值 |",
                          "| Q3 | P1 | 首分拨未上线期的过渡策略 | 优化点四 | 原文未提上线节奏——整体上线还是分批未写 |")
CODE_BAD = GOOD.replace("| Q3 | P1 | 状态枚举 | §二 判定规则 | 原文未列全状态取值 |",
                        "| Q3 | P1 | 状态枚举 | §二 判定规则 | 代码未实现，所以本轮不做 |")
CODE_BAD2 = GOOD.replace("| Q3 | P1 | 状态枚举 | §二 判定规则 | 原文未列全状态取值 |",
                         "| Q3 | P1 | 首分拨取数 | 优化点四 | 优化点四当前未开发（三仓均无），怎么过渡 |")
WITHDRAWN_OK = GOOD.replace("| Q3 | P1 | 状态枚举 | §二 判定规则 | 原文未列全状态取值 |",
                            "| Q3 | P1 | 首分拨上线节奏 | 优化点四 | 原文未提上线节奏 |") + """
### Q3 · 首分拨上线节奏

- **【疑问】** 优化点四当前未开发（三仓均无），上线前怎么过渡？
- **【撤回 · 2026-12-15】** 属开发排期类，非需求原文缺口，撤回（保留历史、不计待答复）。
"""
COLUMN_BAD = GOOD.replace("| 原文位置 | 需求缺口 |", "| 原文位置 | 代码核实结论 |")


def selftest():
    ok = True

    def eq(name, got, exp):
        nonlocal ok
        good = got == exp
        ok = ok and good
        print("  %s %s：%r" % ("✓" if good else "✗", name, got) + ("" if good else "（应为 %r）" % (exp,)))

    tmp = Path(tempfile.mkdtemp(prefix="cl_check_"))
    cases = [("规范样例", GOOD, 0), ("计数不一致", MISMATCH, 2),
             ("编号跳号", GAP, 2), ("原文位置空", NOPOS, 2),
             ("范围排期问题", SCOPE_BAD, 2), ("范围排期问题·上线节奏", SCOPE_BAD2, 2),
             ("代码依据问题", CODE_BAD, 2), ("代码依据问题·未开发三仓无", CODE_BAD2, 2),
             ("已撤回问题豁免", WITHDRAWN_OK, 0),
             ("总览表列名旧口径", COLUMN_BAD, 1)]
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
