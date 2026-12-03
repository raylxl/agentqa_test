# -*- coding: utf-8 -*-
"""qa_gate 命令行：任何宿主/CI/人工都能跑同一套闸门。

子命令
------
check   按阶段跑 gate 闸门，给出 PASS / WARN / DENY
hook    把 stdin 原样转给某个 hook（供各宿主薄封装调用，行为与直连一致）
list    列出闸门注册表与各宿主能力

退出码
------
0  通过（可能有 WARN）
2  被拦截（与 hook 的 deny 语义一致）
1  参数/环境错误
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

# 允许 `python qa_gate.py` 与 `python -m gate.cli` 两种跑法
if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from gate import core  # noqa: E402


def cmd_check(a) -> int:
    files = [str(Path(f)) for f in (a.files or [])]
    if not files:
        print("用法：check --stage pre|post --files <路径...>", file=sys.stderr)
        return 1
    rep = core.check(files, stage=a.stage, tool=a.tool)
    if a.json:
        print(json.dumps(rep.to_dict(), ensure_ascii=False, indent=2))
    else:
        print(core.summary_text(rep))
    return rep.exit_code


def cmd_hook(a) -> int:
    raw = sys.stdin.buffer.read()
    try:
        payload = json.loads(raw.decode("utf-8", errors="replace") or "{}")
    except Exception:
        payload = {}
    code, out, err = core.run_hook(a.name, payload)
    if out:
        sys.stdout.buffer.write(out.encode("utf-8"))
    if err:
        sys.stderr.buffer.write(err.encode("utf-8"))
    return code


def cmd_selftest(a) -> int:
    rows = core.selftest()
    print("闸门自检（fail-closed：任何 RED 都必须当场处置，不许当 PASS）")
    order = {"RED": 0, "WARN": 1, "SKIP": 2, "OK": 3}
    for name, status, msg in sorted(rows, key=lambda r: order.get(r[1], 9)):
        print(f"  {status:5} {name:28} {msg}")
    red = sum(1 for r in rows if r[1] == "RED")
    print(f"\n合计 {len(rows)} 项：OK {sum(1 for r in rows if r[1] == 'OK')} / "
          f"WARN {sum(1 for r in rows if r[1] == 'WARN')} / "
          f"SKIP {sum(1 for r in rows if r[1] == 'SKIP')} / RED {red}")
    return 3 if red else 0


def cmd_list(a) -> int:
    print("闸门注册表")
    print(f"{'name':26} {'role':6} {'event':17} stages            说明")
    for name, s in core.HOOKS.items():
        print(f"{name:26} {s['role']:6} {s['event']:17} {','.join(s['stages']):17} {s['desc']}")
    try:
        from hosts import all_adapters
        print("\n宿主能力")
        print(f"{'宿主':14} {'检测':6} {'技能':6} {'自动闸':8} 档位")
        for ad in all_adapters():
            cap = ad.capabilities()
            print(f"{ad.name:14} {'有' if ad.detect() else '无':6} "
                  f"{'有' if cap.skills else '无':6} {'有' if cap.hooks else '无':8} {cap.kind}")
    except Exception as e:  # hosts 可能尚未安装
        print(f"\n(宿主探测不可用: {e})")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="qa_gate", description="宿主无关闸门 CLI")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("check", help="按阶段跑闸门")
    p.add_argument("--stage", default="pre", choices=list(core.GATE_STAGES))
    p.add_argument("--files", nargs="+", required=True)
    p.add_argument("--tool", default="Write")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("hook", help="转发 stdin 给指定 hook")
    p.add_argument("--name", required=True, choices=list(core.HOOKS))
    p.set_defaults(func=cmd_hook)

    p = sub.add_parser("list", help="列出闸门与宿主能力")
    p.set_defaults(func=cmd_list)

    p = sub.add_parser("selftest", help="自检闸门本身是否还有效（崩溃=红）")
    p.set_defaults(func=cmd_selftest)

    a = ap.parse_args(argv)
    return a.func(a)


if __name__ == "__main__":
    sys.exit(main())
