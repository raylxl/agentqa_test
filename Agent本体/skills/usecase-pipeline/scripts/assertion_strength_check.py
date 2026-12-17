# -*- coding: utf-8 -*-
"""断言强度检查：首版生成后、组装前，按"必须断言的字段/组合"规则逐条核对章节。

背景（2026-12-17 充值 12.24 验证跑复盘）：覆盖种子检查（coverage_seed_check.py）只保证
"样本出现"，管不住"断言强度"——首版可能提到 220313 却没断言"不显示自身平台账户"、
提到汇付却没断言账单渠道/方式落值。本脚本把三轮质疑抓出的内容损失（G1~G13）固化成规则库，
在组装前机器拦截。

规则格式（--rules JSON）：
{
  "requirement": "快运充值 12.24",
  "rules": [
    {"id": "G1-自身排除", "chapter": "CZ1", "pattern": "不显示.{0,12}自身平台账户",
     "min": 2, "severity": "P0", "desc": "一级网点须断言不显示自身平台账户名称"},
    {"id": "R2-英文键名", "chapter": "*", "pattern": "RECHARGE_|pay_[a-z]",
     "max": 0, "severity": "P1", "desc": "正文禁英文键名（应白话化）"}
  ]
}
- min：本章该 pattern 至少出现次数；max：至多出现次数（负向规则用 max=0）
- chapter="*"：全册所有章节合计
- 退出码：0=全绿；1=有违规；2=输入错（rules 非 JSON / 章节缺失）
"""
import argparse
import io
import json
import os
import re
import sys


def load_rules(path):
    try:
        d = json.load(io.open(path, encoding="utf-8-sig"))
    except Exception as e:
        print(f"[ERROR] rules 非 JSON：{path}：{e}", file=sys.stderr)
        sys.exit(2)
    rules = d.get("rules") if isinstance(d, dict) else None
    if not isinstance(rules, list) or not rules:
        print(f"[ERROR] rules 必须是非空数组：{path}", file=sys.stderr)
        sys.exit(2)
    return d.get("requirement", ""), rules


def chapter_texts(chapter_dir):
    texts = {}
    for fn in sorted(os.listdir(chapter_dir)):
        if not fn.endswith(".md") or fn.startswith("_"):
            continue
        m = re.match(r"^(\d+)_([A-Za-z0-9]+)(?:_[^/]*)?\.md$", fn)
        if m:
            key = m.group(2)
        else:
            m2 = re.match(r"^(s[A-Za-z0-9]+)(?:_[^/]*)?\.md$", fn)
            if not m2:
                continue
            key = m2.group(1)
        texts[key] = io.open(os.path.join(chapter_dir, fn), encoding="utf-8").read()
    return texts



def _cell_text(text, field_names):
    """提取五列表格中指定字段的单元格文本（竖排 | 字段 | 内容 |）"""
    out = []
    for m in re.finditer(r'^\| ([^|]+?) \| (.+?) \|\s*$', text, re.M):
        name = m.group(1).strip()
        if name in field_names:
            out.append(m.group(2))
    return '\n'.join(out)


def _scoped_text(chapter_text, all_text, scope):
    if scope == 'body':
        return _cell_text(chapter_text, {'前置条件', '操作步骤', '预期结果'})
    if scope == 'steps':
        return _cell_text(chapter_text, {'操作步骤'})
    if scope == 'expected':
        return _cell_text(chapter_text, {'预期结果'})
    return chapter_text

def main():
    ap = argparse.ArgumentParser(description="断言强度检查（组装前首版断言核对）")
    ap.add_argument("--chapter-dir", required=True)
    ap.add_argument("--rules", required=True)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()

    if a.selftest:
        return selftest()

    if not os.path.isdir(a.chapter_dir):
        print(f"[ERROR] 目录不存在：{a.chapter_dir}", file=sys.stderr)
        sys.exit(2)
    requirement, rules = load_rules(a.rules)
    texts = chapter_texts(a.chapter_dir)
    if not texts:
        print(f"[ERROR] 目录无分章 md（NN_前缀.md）：{a.chapter_dir}", file=sys.stderr)
        sys.exit(2)
    all_text = "\n".join(texts.values())

    violations = []
    for r in rules:
        rid = r.get("id") or "<no-id>"
        ch = r.get("chapter") or "*"
        pattern = r.get("pattern")
        if not pattern:
            violations.append({"id": rid, "chapter": ch, "desc": "规则缺 pattern", "actual": 0})
            continue
        raw = all_text if ch == "*" else texts.get(ch, "")
        text = _scoped_text(raw, all_text, r.get("scope"))
        n = len(re.findall(pattern, text))
        lo, hi = r.get("min"), r.get("max")
        bad = (lo is not None and n < lo) or (hi is not None and n > hi)
        if bad:
            violations.append({
                "id": rid, "chapter": ch, "desc": r.get("desc", ""),
                "severity": r.get("severity", ""), "actual": n,
                "expect": ("min=%s" % lo) if lo is not None else ("max=%s" % hi),
            })

    result = {"ok": not violations, "requirement": requirement, "total": len(rules), "violations": violations}
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=1))
    else:
        print("=== 断言强度检查 ===")
        print(f"规则数={len(rules)} 违规={len(violations)}")
        for v in violations:
            print(f"[WEAK] {v['id']}（{v['chapter']}，{v['severity']}）：{v['desc']}｜实际 {v['actual']}，要求 {v['expect']}")
        print("结论：" + ("全绿" if not violations else f"需修 {len(violations)} 项（断言强度不足）"))
    sys.exit(0 if not violations else 1)


def selftest():
    import tempfile
    d = tempfile.mkdtemp(prefix="assert_selftest_")
    io.open(os.path.join(d, "11_CZ1.md"), "w", encoding="utf-8").write(
        "#### TC-CZ1-01 x（P0）\n| 预期结果 | 不显示该网点自身平台账户名称 |\n")
    io.open(os.path.join(d, "12_CZ2.md"), "w", encoding="utf-8").write(
        "#### TC-CZ2-01 y（P0）\n| 预期结果 | pay_channel=0 |\n")
    rules = {"requirement": "selftest", "rules": [
        {"id": "OK", "chapter": "CZ1", "pattern": "不显示.{0,12}自身平台账户", "min": 1},
        {"id": "WEAK", "chapter": "CZ2", "pattern": "不显示.{0,12}自身平台账户", "min": 1},
        {"id": "NEG", "chapter": "*", "pattern": "pay_[a-z]", "max": 0},
    ]}
    rp = os.path.join(d, "rules.json")
    io.open(rp, "w", encoding="utf-8").write(json.dumps(rules, ensure_ascii=False))
    import subprocess
    p = subprocess.run([sys.executable, "-X", "utf8", __file__, "--chapter-dir", d, "--rules", rp],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    ok = (p.returncode == 1 and "WEAK" in p.stdout and "NEG" in p.stdout and "OK" not in p.stdout.split("WEAK")[0].split("[WEAK]")[-1][:4])
    print("[SELFTEST]", "OK" if ok else "FAIL")
    print(p.stdout)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
