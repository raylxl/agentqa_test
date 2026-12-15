# -*- coding: utf-8 -*-
"""domain_std_gen.py — 域标准骨架生成器（v1 2026-12-15）

目的：新域没有《{菜单}_用例编写标准》时，从《需求理解说明》按章节摘录出域标准骨架
（域事实/口径速查/判重/计费统计/转测/证据索引），省掉从零手写 10 分钟；摘录内容标注
"待人工校订"，不生成新结论、不改写原文。

用法：
  python domain_std_gen.py --understanding <理解说明.md> --out <域标准骨架.md> [--menu <菜单>] [--selftest]
退出码：0=成功；2=输入错误。
"""
import argparse
import datetime as _dt
import io
import os
import re
import sys

SECTION_MAP = [
    ("一、域事实（菜单/页面/字段/枚举）", ["结构常量", "菜单与数据落点", "域事实"]),
    ("二、口径速查（答疑/代码核实）", ["历史答疑", "答疑闭环", "代码核实结论", "口径速查"]),
    ("三、判重矩阵", ["判定矩阵", "判重"]),
    ("四、计费/统计规则", ["计费规则", "统计规则", "处理链路"]),
    ("五、转测校准清单", ["转测校准"]),
    ("六、证据索引", ["证据索引", "代码基线"]),
]


def sections(text):
    out = []
    for m in re.finditer(r"(?m)^##\s+(.+)$", text):
        start = m.end()
        nxt = re.search(r"(?m)^##\s+", text[start:])
        body = text[start:start + nxt.start()] if nxt else text[start:]
        out.append((m.group(1).strip(), body.strip()))
    return out


def build(text, menu):
    secs = sections(text)
    lines = []
    lines.append("# %s_用例编写标准_v1（骨架）" % menu)
    lines.append("")
    lines.append("> 由 domain_std_gen.py 从《需求理解说明》摘录生成（%s），**待人工校订**；"
                 "摘录不改写原文，缺项以 `{ 待补 }` 标注。" % _dt.date.today().isoformat())
    lines.append("> 使用：补全域事实/口径后，按 L1 通用＋适用族标准执行；与理解说明冲突时以理解说明为准。")
    lines.append("")
    for title, keys in SECTION_MAP:
        lines.append("## %s" % title)
        lines.append("")
        hit = []
        for name, body in secs:
            if any(k in name for k in keys):
                hit.append(body[:8000])
        if hit:
            lines.append("\n\n".join(hit))
        else:
            lines.append("{ 待补：理解说明未找到对应章节 }")
        lines.append("")
    return "\n".join(lines) + "\n"


def selftest():
    import tempfile
    text = """# 需求理解说明

## 三、结构常量（页面/字段/枚举）

枚举：A/B/C。

## 八、历史答疑（Q1-Q21）

Q1 结论。

## 十、转测校准

观察项 1。
"""
    tmp = tempfile.mkdtemp(prefix="dsg_")
    p = os.path.join(tmp, "u.md")
    io.open(p, "w", encoding="utf-8").write(text)
    out = build(io.open(p, encoding="utf-8").read(), "样例菜单")
    ok = ("样例菜单_用例编写标准_v1" in out and "枚举：A/B/C" in out and "Q1 结论" in out
          and "观察项 1" in out and "待人工校订" in out)
    print("  %s 样例：域事实/答疑/转测摘录 %s" % ("✓" if ok else "✗", "命中" if ok else "缺失"))
    print("[%s] domain_std_gen selftest %s" % ("GREEN" if ok else "RED", "全过" if ok else "有失败项"))
    return 0 if ok else 1


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--understanding")
    ap.add_argument("--out")
    ap.add_argument("--menu", default="菜单")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.understanding or not os.path.isfile(a.understanding) or not a.out:
        print("[ERROR] --understanding/--out 必填且理解说明存在")
        return 2
    text = io.open(a.understanding, encoding="utf-8-sig", errors="replace").read()
    io.open(a.out, "w", encoding="utf-8", newline="").write(build(text, a.menu))
    print("[OK ] 域标准骨架已写 %s" % a.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
