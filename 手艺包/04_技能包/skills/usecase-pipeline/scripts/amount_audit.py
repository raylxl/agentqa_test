# -*- coding: utf-8 -*-
"""amount_audit.py — 金额断言自动复核（v1 2026-12-15）

目的：把用例里"公式=金额"的算式独立重算一遍，替代质疑 A/B 每轮 30~50 条人工验算
（错算/尾差/四舍五入类问题直接机器暴露）。

做法（不改用例格式）：解析每个 TC 的「预期结果」「判断依据」，找 `= 数字` 的赋值点，
取其前面最长的纯数学后缀（数字/括号/四则运算），用 Decimal 独立求值，与断言值比对（容差 0.011）。

支持：全角括号/×/−/＋/÷、数字千分位、`（公式）=17050.00`、`X=公式`（公式在赋值号右侧）。
跳过：中文标签赋值（统计天数=31、仓位免考核量（kg）=31000）、纯常量、无法解析的 prose。

用法：
  python amount_audit.py --book <成册.md> [--warn-only] [--strict] [--json]
  python amount_audit.py --selftest
退出码：0=无错算（或 --warn-only）；1=有错算；2=输入错误。
"""
import argparse
import io
import json
import re
import sys
from decimal import Decimal, InvalidOperation

TC_RE = re.compile(r"(?m)^####\s+(TC-[A-Za-z0-9-]+)\s+(.*?)\s*（(P[0-3])）(?:~~)?(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$")
CELL_RE = re.compile(r"(?m)^\|\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*\|\s*(.*?)\s*\|\s*$")
ASSIGN_RE = re.compile(r"=\s*([0-9][0-9,]*\.?[0-9]*)")
MATH_SUFFIX_RE = re.compile(r"([0-9()+\-*/. \t]+)$")
NUM_RE = re.compile(r"\d+(?:\.\d+)?")


def norm(s):
    table = {"（": "(", "）": ")", "×": "*", "x": "*", "X": "*", "−": "-", "－": "-",
             "＋": "+", "÷": "/", "，": ",", "％": "%", "　": " "}
    for a, b in table.items():
        s = s.replace(a, b)
    return s


def safe_eval(expr):
    expr = expr.replace(",", "")
    expr = re.sub(r"\s+", "", expr)
    if not re.fullmatch(r"[0-9+\-*/().]+", expr):
        return None
    if not re.search(r"[+\-*/]", expr):
        return None
    if len(NUM_RE.findall(expr)) < 2:
        return None
    if re.search(r"\d\s*\(", expr) or re.search(r"\)\s*\d", expr):
        return None
    # 只允许数字与四则运算，禁用名字/属性
    try:
        val = eval(expr, {"__builtins__": {}}, {})  # noqa: S307 — 已白名单字符
        return Decimal(str(val))
    except Exception:
        return None


def _math_suffix(s):
    m = re.search(r"([0-9()+\-*/. 	]+)$", s)
    return m.group(1).strip() if m else ""


def _math_prefix(s):
    m = re.match(r"([0-9()+\-*/. 	]+)", s)
    return m.group(1).strip() if m else ""


def _is_num(s):
    return bool(re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", s or ""))


def audit(text):
    checked, bad, skipped = 0, [], 0
    special = re.compile(r"=\s*([0-9][0-9,]*\.?[0-9]*)\s*[（(]([^（）()]{3,120})[）)]")
    for m in TC_RE.finditer(text):
        tc = m.group(1)
        start = m.end()
        nxt = TC_RE.search(text, start)
        block = text[start:nxt.start() if nxt else len(text)]
        cells = dict(CELL_RE.findall(block))
        blob = cells.get("预期结果", "") + " " + cells.get("判断依据", "")
        seen = set()
        # ① 期望值（公式）形态：=10.02（(3−1)×5.01）
        for sm in special.finditer(blob):
            expected = Decimal(sm.group(1).replace(",", ""))
            expr = norm(sm.group(2))
            val = safe_eval(expr)
            if val is None:
                continue
            key = ("special:" + expr, str(expected))
            if key in seen:
                continue
            seen.add(key)
            checked += 1
            if abs(val - expected) > Decimal("0.011"):
                bad.append({"tc": tc, "expr": expr, "expected": str(expected),
                            "computed": str(val), "diff": str(val - expected)})
        # ② 链式 = 形态
        for am in re.finditer("=", blob):
            left = norm(blob[max(0, am.start() - 240):am.start()])
            rest = blob[am.end(): am.end() + 240]
            cut = re.split("=|<br>|；|;|。|" + chr(10), rest, maxsplit=1)[0]
            right = norm(cut)
            lm, rm = _math_suffix(left), _math_prefix(right)
            # 右值是中间步骤（后接 → + - * /）→ 不是最终断言，跳过
            tail = right[len(rm):].lstrip()
            if _is_num(rm) and tail[:1] in ("→", "+", "-", "*", "/"):
                skipped += 1
                continue
            lv = safe_eval(lm) if (lm and not _is_num(lm)) else None
            rv = safe_eval(rm) if (rm and not _is_num(rm)) else None
            pair = None
            if _is_num(rm) and lv is not None:
                pair = (lm, Decimal(rm), lv)
            elif _is_num(lm) and len(lm) >= 3 and rv is not None:
                pair = (rm, Decimal(lm), rv)
            if pair is None:
                skipped += 1
                continue
            expr, expected, val = pair
            key = (expr, str(expected))
            if key in seen:
                continue
            seen.add(key)
            checked += 1
            if abs(val - expected) > Decimal("0.011"):
                bad.append({"tc": tc, "expr": expr, "expected": str(expected),
                            "computed": str(val), "diff": str(val - expected)})
    return {"checked": checked, "bad": bad, "skipped": skipped}


def selftest():
    import tempfile
    ok = True
    good = """## 01、样例（2 条）

#### TC-QP1-01 金额一（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 略 |
| 操作步骤 | 1. 查看 |
| 预期结果 | 考核金额（元）=（(2000−1200)×0.31+(3000−2000)×0.19）=438.00 |
| 判断依据 | 公式 |
| 测试方法 | 场景法 |

#### TC-QP1-02 金额二（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 略 |
| 操作步骤 | 1. 查看 |
| 预期结果 | 考核金额（元）=(93000−31000)×0.13+(124000−93000)×0.29=17050.00 |
| 判断依据 | 公式 |
| 测试方法 | 场景法 |
"""
    bad = good.replace("438.00", "437.00")
    r1 = audit(good)
    r2 = audit(bad)
    c1 = (r1["checked"] >= 2 and not r1["bad"])
    c2 = (len(r2["bad"]) == 1)
    print("  %s 正常样例：checked=%d（应≥2）bad=%d（应0）" % ("✓" if c1 else "✗", r1["checked"], len(r1["bad"])))
    print("  %s 错算样例：bad=%d（应1）" % ("✓" if c2 else "✗", len(r2["bad"])))
    ok = c1 and c2
    print("[%s] amount_audit selftest %s" % ("GREEN" if ok else "RED", "全过" if ok else "有失败项"))
    return 0 if ok else 1


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--warn-only", action="store_true")
    ap.add_argument("--strict", action="store_true", help="兼容位；错算默认即非零")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.book:
        print("[ERROR] --book 必填")
        return 2
    text = io.open(a.book, encoding="utf-8-sig", errors="replace").read()
    r = audit(text)
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=1))
    else:
        print("=== 金额断言复核 ===")
        print("可解析算式=%d；错算=%d；跳过（标签/常量/prose）=%d"
              % (r["checked"], len(r["bad"]), r["skipped"]))
        for b in r["bad"]:
            print("[FAIL] %s｜%s｜期望 %s｜实算 %s｜差 %s"
                  % (b["tc"], b["expr"][:80], b["expected"], b["computed"], b["diff"]))
        print("结论：%s" % ("全绿" if not r["bad"] else "错算 %d 项" % len(r["bad"])))
    if r["bad"] and not a.warn_only:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
