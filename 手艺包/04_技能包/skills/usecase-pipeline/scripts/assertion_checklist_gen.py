# -*- coding: utf-8 -*-
"""轮1 断言清单生成：把域规则库 + BRIEF §四 覆盖要求合成"逐章必须断言"清单。

背景（2026-12-17 税务/空仓复盘）：轮1 硬性 38~63 条里过半属"生成时未按域标准 §3.1
断言锚点写"。本脚本把规则库（assertion_rules.<域>.json）与 BRIEF §四 覆盖要求合成为
逐章清单，轮1 A/B 代理按清单逐条核对——不重推导全部、只核"必须断言"项，轮1 硬性预计 -50%+。

用法：
  python -X utf8 assertion_checklist_gen.py --rules <域规则.json> [--brief <BRIEF.md>] --out <清单.md>
  python -X utf8 assertion_checklist_gen.py --rules ... --stdout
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


def parse_brief_coverage(brief_path):
    """抽 BRIEF §四 章节规划表：{章码: 覆盖要求文本}。"""
    if not brief_path or not os.path.isfile(brief_path):
        return {}
    out = {}
    for line in io.open(brief_path, encoding="utf-8-sig"):
        s = line.strip()
        if not s.startswith("|") or s.count("|") < 4:
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        # 章 | 章名 | 前缀 | 章码 | 目标 | 覆盖要求 | 分工
        if len(cells) >= 6 and re.match(r"^\d{1,2}$", cells[0]):
            out[cells[3] or cells[2]] = cells[5]
    return out


def render(requirement, rules, brief_cov):
    by_chap = {}
    for r in rules:
        ch = r.get("chapter") or "*"
        by_chap.setdefault(ch, []).append(r)
    lines = ["# %s · 轮1 断言清单（逐章必须核对）" % (requirement or "需求"),
             "",
             "> 来源=域规则库 assertion_rules + BRIEF §四 覆盖要求；轮1 A/B 代理按本清单逐条核"
             "「预期结果里是否有该断言」，不重推导全部。负向规则（max=0）核「是否已清零」。",
             ""]
    order = [k for k in by_chap if k != "*"] + (["*"] if "*" in by_chap else [])
    for ch in order:
        lines.append("## %s" % ("全册（跨章）" if ch == "*" else ch))
        if ch in brief_cov and brief_cov[ch]:
            lines += ["", "**BRIEF §四 覆盖要求**：%s" % brief_cov[ch][:600]]
        lines += ["", "| 规则 | 级别 | 必须断言（pattern） | 次数 | 说明 |", "| --- | --- | --- | --- | --- |"]
        for r in by_chap[ch]:
            n = r.get("min")
            cnt = "≥%s" % n if n is not None else ("≤%s" % r.get("max") if r.get("max") is not None else "-")
            pat = r.get("pattern", "").replace("|", "\\|")
            lines.append("| %s | %s | `%s` | %s | %s |" % (
                r.get("id", ""), r.get("severity", ""), pat, cnt, (r.get("desc", "") or "")[:80]))
        lines.append("")
    lines += ["## 核对方法",
              "",
              "1. 对每章逐条核 pattern 是否在「预期结果」格出现（负向规则核 0 次）；",
              "2. 缺失项回分章源补断言（不删条、不改判据）；",
              "3. 全清单核完后跑 `assertion_strength_check.py` 机检复核（应全绿）。",
              ""]
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser(description="轮1 断言清单生成")
    ap.add_argument("--rules", required=True)
    ap.add_argument("--brief", help="BRIEF.md（可选，抽 §四 覆盖要求）")
    ap.add_argument("--out", help="输出 md 路径（缺省 stdout）")
    ap.add_argument("--stdout", action="store_true")
    a = ap.parse_args()
    requirement, rules = load_rules(a.rules)
    brief_cov = parse_brief_coverage(a.brief)
    text = render(requirement, rules, brief_cov)
    if a.out and not a.stdout:
        io.open(a.out, "w", encoding="utf-8", newline="\n").write(text)
        print(f"清单已写入：{a.out}（{len(rules)} 条规则）")
    else:
        print(text)


if __name__ == "__main__":
    main()
