# -*- coding: utf-8 -*-
"""执行前环境就绪检查：把"转测/数据/账号/通道/样本"逐项打勾，阻塞项一次列清。

背景（2026-12-17 配送 12.24 复盘）：执行轮 10h25m57s 里 8h54m 是 BLOCKED 等待——
154 条目标卡在计费环境未就绪，不是执行慢。本脚本把"开跑前先确认环境"做成机检，
阻塞项在开跑前一次列清（谁负责/缺什么/影响哪些 TC 组），不再执行到一半才发现。

用法：
  python -X utf8 env_readiness_check.py --checks <checks.json> [--out <报告.md>] [--json]
  checks.json 格式：
  {
    "requirement": "云仓 配送价格 11.30/12.24",
    "checked_at": "2026-12-17 15:00",
    "items": [
      {"id": "ENV-01", "category": "转测", "desc": "计费环境已转测", "status": "ok",
       "evidence": "转测通知 12-16", "owner": "开发", "tc_groups": ["BILL-*"]},
      {"id": "ENV-02", "category": "数据", "desc": "PRE-06 日期覆盖通道", "status": "blocked",
       "evidence": "", "owner": "开发", "tc_groups": ["WINDOW-*"]}
    ]
  }
  status 枚举：ok=就绪 / blocked=阻塞 / na=不适用（须写 reason）
退出码：0=无阻塞（可开跑）；1=存在阻塞；2=输入错。
"""
import argparse
import io
import json
import os
import sys

VALID = ("ok", "blocked", "na")


def load(path):
    try:
        d = json.load(io.open(path, encoding="utf-8-sig"))
    except Exception as e:
        print(f"[ERROR] checks 非 JSON：{path}：{e}", file=sys.stderr)
        sys.exit(2)
    items = d.get("items") if isinstance(d, dict) else None
    if not isinstance(items, list) or not items:
        print(f"[ERROR] items 必须是非空数组：{path}", file=sys.stderr)
        sys.exit(2)
    for i, it in enumerate(items, 1):
        if not isinstance(it, dict) or it.get("status") not in VALID:
            print(f"[ERROR] 第 {i} 项 status 必须是 {VALID}：{it}", file=sys.stderr)
            sys.exit(2)
    return d


def render(d, as_json=False):
    items = d["items"]
    ok = [x for x in items if x["status"] == "ok"]
    blocked = [x for x in items if x["status"] == "blocked"]
    na = [x for x in items if x["status"] == "na"]
    result = {
        "requirement": d.get("requirement", ""),
        "checked_at": d.get("checked_at", ""),
        "total": len(items), "ok": len(ok), "blocked": len(blocked), "na": len(na),
        "can_start": not blocked,
        "blocked": blocked,
    }
    if as_json:
        print(json.dumps(result, ensure_ascii=False, indent=1))
        return result
    print("=== 执行前环境就绪检查 ===")
    print(f"需求：{result['requirement']} ｜ 检查时间：{result['checked_at']}")
    print(f"总项={len(items)} 就绪={len(ok)} 阻塞={len(blocked)} 不适用={len(na)}")
    print()
    print("| 编号 | 类别 | 准备项 | 状态 | 负责人 | 影响 TC 组 | 证据 |")
    print("| --- | --- | --- | --- | --- | --- | --- |")
    for x in items:
        st = {"ok": "✅ 就绪", "blocked": "⛔ 阻塞", "na": "➖ 不适用"}[x["status"]]
        print("| %s | %s | %s | %s | %s | %s | %s |" % (
            x.get("id", ""), x.get("category", ""), x.get("desc", ""), st,
            x.get("owner", ""), ",".join(x.get("tc_groups", [])) or "-", x.get("evidence", "") or "-"))
    if blocked:
        print()
        print("### ⛔ 阻塞清单（开跑前必须清）")
        for x in blocked:
            print("- **%s** %s（负责人：%s；影响：%s）" % (
                x.get("id", ""), x.get("desc", ""), x.get("owner", "?"),
                ",".join(x.get("tc_groups", [])) or "全册"))
    print()
    print("结论：" + ("✅ 可开跑（无阻塞）" if not blocked else f"⛔ 不可开跑（{len(blocked)} 项阻塞）"))
    return result


def main():
    ap = argparse.ArgumentParser(description="执行前环境就绪检查")
    ap.add_argument("--checks", required=True)
    ap.add_argument("--out", help="报告输出 md 路径（可选）")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if not os.path.isfile(a.checks):
        print(f"[ERROR] 文件不存在：{a.checks}", file=sys.stderr)
        sys.exit(2)
    d = load(a.checks)
    if a.out:
        import contextlib
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            result = render(d)
        io.open(a.out, "w", encoding="utf-8", newline="\n").write(buf.getvalue())
        print(f"报告已写入：{a.out}")
    else:
        result = render(d, as_json=a.json)
    sys.exit(0 if result["can_start"] else 1)


if __name__ == "__main__":
    main()
