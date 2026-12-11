# -*- coding: utf-8 -*-
r"""全量流程工具（2026-12-10 · 优化项 A/B/C/D/E 落地）

子命令：
  outline   <需求文档.md>                      结构预扫描：标题/表格/行数/章节行范围（优化 D）
  brief     --name --lines --chapters --risks  生成 BRIEF（优化 A：BRIEF 脚本化）
  expand    --in <tsv> --chapter "一、xxx"     把"一行一用例"展开成标准五列表（优化 E：分章模板化）
  book      --dir <分章目录> --title          拼接成册＋结构自检（优化 B：组装一键化）
  autocount --file <清单.md>                  按表内实际重算 P0/P1/P2 并写回文首（优化 C）

用法示例：
  python fullrun_tools.py outline "D:\...\财务需求2026_云仓_云仓账单_11.30_v1.md"
  python fullrun_tools.py brief --name "云仓账单 11.30" --lines 101 --chapters "01|查询与展示|TC-BILQ|9;02|重算|TC-BILR|9" --out brief.md
  python fullrun_tools.py expand --in tsv.txt --chapter "一、查询与展示（9 条）" --out ch01.md
  python fullrun_tools.py book --dir "D:\...\分章" --title "云仓账单 11.30" --out 册.md
  python fullrun_tools.py autocount --file 清单.md
"""
import io
import os
import re
import sys
import glob
import argparse
import collections

STD_COLS = ["前置条件", "操作步骤", "预期结果", "判断依据", "测试方法"]


def cmd_outline(a):
    p = a.file
    lines = io.open(p, encoding="utf-8").read().split("\n")
    print(f"# 结构预扫：{os.path.basename(p)}")
    print(f"总行数：{len(lines)}｜图片引用：{sum(1 for l in lines if l.startswith('!['))}｜表格行：{sum(1 for l in lines if l.startswith('|'))}")
    print("\n## 一级标题/关键锚点（据此决定精读范围）")
    for i, l in enumerate(lines, 1):
        s = l.strip()
        if not s:
            continue
        if s.startswith("#") or re.match(r"^[一二三四五六七八九十]+[、）]", s) or s.startswith("优化点"):
            print(f"  L{i:>4}  {s[:60]}")
    print("\n## 表格块（起点行 → 列数）")
    in_t = False
    for i, l in enumerate(lines, 1):
        if l.startswith("|"):
            if not in_t:
                cols = l.count("|") - 1
                print(f"  L{i:>4}  起，约 {cols} 列")
                in_t = True
        else:
            in_t = False
    print("\n## 建议精读段（按锚点切分，长表格可跳读）")
    print("  见上锚点行号，按需 read offset/limit 分段读取")


def cmd_brief(a):
    chs = [x for x in a.chapters.split(";") if x.strip()]
    rows = []
    total = 0
    for c in chs:
        parts = c.split("|")
        if len(parts) == 4:
            no, nm, pre, n = parts
            total += int(n)
            rows.append(f"| {no} | {nm} | {pre} | {n} |")
    if not a.points:
        print("[brief] 拒绝生成：缺少 --points（功能点清单文件）。正本要求 BRIEF 必须内嵌覆盖矩阵，"
              "条数由覆盖要求决定，不得先估条数。")
        return 2
    out = [f"# BRIEF（{a.name} · 全量基线轮）", "",
           f"> 覆盖矩阵来源：{a.points}（功能点逐条落位；**条数由覆盖要求决定，不给估算值**）", "",
           f"> 输入：需求文档 {a.lines} 行（全文通读）＋理解说明＋待确认清单｜档位：{'完整档' if a.lines >= 200 else '标准档'}", "",
           "## 一、策略卡", "", "| 项 | 内容 |", "| --- | --- |",
           f"| 关键风险 | {a.risks or '见清单 P0'} |",
           f"| 条数预估 | 合计约 {total} 条 |",
           f"| 入口条件 | 见理解说明 §范围 |",
           "| 出口条件 | 前缀连续、每条含 `（源：…）` |", "",
           "## 二、章节规划", "", "| 章 | 章名 | TC 前缀 | 条数 |", "|---|---|---|---|"]
    out += rows + ["", f"合计 **{total} 条**。", "", "## 三、禁止项", "", "- 不写执行态结论；`（源：…）` 必带；造数 `TEST_`"]
    io.open(a.out, "w", encoding="utf-8", newline="\n").write("\n".join(out) + "\n")
    print(f"[brief] {a.out} · 章节 {len(rows)} · 预估 {total} 条")


def cmd_expand(a):
    """输入：每行 `ID<TAB>优先级<TAB>标题<TAB>前置<TAB>步骤<TAB>预期<TAB>源`
    输出：标准五列表 MD（前置/操作步骤/预期结果/判断依据/测试方法）"""
    rows = []
    for ln in io.open(a.file, encoding="utf-8-sig"):
        ln = ln.rstrip("\n")
        if not ln.strip() or ln.startswith("#"):
            continue
        f = ln.replace("\ufeff", "").split("\t")
        if len(f) < 7:
            f += [""] * (7 - len(f))
        rows.append(f[:7])
    out = [f"## {a.chapter}", ""]
    for tid, pri, title, pre, step, exp, src in rows:
        out += [f"#### {tid} {title}（{pri}）", "",
                "| 列 | 内容 |", "| --- | --- |",
                f"| 前置条件 | {pre} |",
                f"| 操作步骤 | {step} |",
                f"| 预期结果 | {exp} |",
                f"| 判断依据 | {src} |",
                f"| 测试方法 | {'场景法'} |", ""]
    io.open(a.out, "w", encoding="utf-8", newline="\n").write("\n".join(out))
    print(f"[expand] {a.out} · {len(rows)} 条")


def cmd_book(a):
    files = sorted(glob.glob(os.path.join(a.dir, "*.md")))
    parts = [f"# {a.title} 测试用例（全量基线轮）",
             f"> 依据：理解说明＋待确认清单（假定口径）；手工拼装（非存量八册）", ""]
    for f in files:
        parts.append(io.open(f, encoding="utf-8").read().rstrip())
        parts.append("")
    txt = "\n".join(parts)
    io.open(a.out, "w", encoding="utf-8", newline="\n").write(txt)
    ids = re.findall(r"#### (TC-[A-Z]+)-(\d+)", txt)
    per = collections.defaultdict(list)
    for pre, no in ids:
        per[pre].append(int(no))
    bad = []
    for pre, ns in per.items():
        ns.sort()
        if ns != list(range(1, len(ns) + 1)):
            bad.append(pre)
    print(f"[book] {a.out} · 章 {len(files)} · TC {txt.count('#### TC-')} · 前缀 {len(per)} · 断号 {bad or '无'}")
    return 0 if not bad else 1


def cmd_autocount(a):
    txt = io.open(a.file, encoding="utf-8").read()
    cnt = collections.Counter()
    total = 0
    for m in re.finditer(r"^\|\s*([A-Z]\d+)\s*\|\s*(P[012])\s*\|", txt, re.M):
        cnt[m.group(2)] += 1
        total += 1
    new = re.sub(r"P0（\d+ 项）／P1（\d+ 项）／P2（\d+ 项）",
                 f"P0（{cnt['P0']} 项）／P1（{cnt['P1']} 项）／P2（{cnt['P2']} 项）", txt, count=1)
    new = re.sub(r"状态：\d+ 项（[^）]*）", f"状态：{total} 项（P0 {cnt['P0']}／P1 {cnt['P1']}／P2 {cnt['P2']}）", new, count=1)
    io.open(a.file, "w", encoding="utf-8", newline="\n").write(new)
    print(f"[autocount] 共 {total} 项 · P0 {cnt['P0']} / P1 {cnt['P1']} / P2 {cnt['P2']} · 已写回文首")


def cmd_coverage(a):
    """门禁A 覆盖度统计：解析覆盖矩阵 md 的判定列，输出 足/弱/零 + 缺口"""
    import collections
    rows = []
    for ln in io.open(a.file, encoding="utf-8-sig"):
        s = ln.strip()
        if not s.startswith("|"):
            continue
        cols = [c.strip() for c in s.strip("|").split("|")]
        if len(cols) < 4:
            continue
        verdict = None
        for c in cols[::-1]:
            if c in ("足", "弱", "零") or c.startswith("**零**"):
                verdict = "零" if "零" in c else c
                break
        if verdict is None:
            continue
        rows.append((cols[0], cols[-2] if len(cols) >= 2 else "", verdict))
    cnt = collections.Counter(v for _, _, v in rows)
    total = sum(cnt.values())
    print(f"[coverage] 功能点 {total} ｜ 足 {cnt['足']} ｜ 弱 {cnt['弱']} ｜ 零 {cnt['零']}")
    if total:
        cover = cnt["足"] / total * 100
        print(f"[coverage] 严格覆盖率（仅足） {cover:.1f}% ｜ 含弱 {100 - cnt['零']/total*100:.1f}%")
        need = 0
        for _, _, v in rows:
            need += {"零": 2, "弱": 1}.get(v, 0)
        print(f"[coverage] 补齐所需最少新增/改造条数 ≈ {need}")
        gaps = [r for r in rows if r[2] != "足"]
        if gaps:
            print("[coverage] 缺口清单：")
            for gid, tc, v in gaps:
                print(f"   {v:2} {gid:6} {(tc or '—')[:28]}")
    return 0 if cnt["零"] == 0 else 1



def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("outline"); p.add_argument("file"); p.set_defaults(f=cmd_outline)
    p = sub.add_parser("brief"); p.add_argument("--name", required=True); p.add_argument("--lines", type=int, default=0)
    p.add_argument("--chapters", default=""); p.add_argument("--risks", default=""); p.add_argument("--points", default=""); p.add_argument("--out", required=True)
    p.set_defaults(f=cmd_brief)
    p = sub.add_parser("expand"); p.add_argument("--in", dest="file", required=True); p.add_argument("--chapter", required=True)
    p.add_argument("--out", required=True); p.set_defaults(f=cmd_expand)
    p = sub.add_parser("book"); p.add_argument("--dir", required=True); p.add_argument("--title", required=True)
    p.add_argument("--out", required=True); p.set_defaults(f=cmd_book)
    p = sub.add_parser("autocount"); p.add_argument("--file", required=True); p.set_defaults(f=cmd_autocount)
    p = sub.add_parser("coverage"); p.add_argument("--file", required=True); p.set_defaults(f=cmd_coverage)
    a = ap.parse_args()
    sys.exit(a.f(a) or 0)


if __name__ == "__main__":
    main()
