# -*- coding: utf-8 -*-
r"""fix_regress.py — 修复回归包（v1 2026-12-15）

目的：修复代理交稿前/组装前一次性扫掉"修复引入的新硬伤"（货量考核政策 12.24 轮3~轮5 实证：
BOM 致章头识别失败、预期跨引用他例编号、机制括号进预期、章/节条数不一致、导出列数互相矛盾、
造数同键冲突）。只报不改。

检查项（硬性 → 非零退出）：
  1) 编码：BOM（EF BB BF）与 CRLF（回车换行）
）
  2) 四格污染：标题/前置/步骤/预期/测试方法含 Q\d、N\d、R-\d、§、依据需求原文、拍板
  3) 预期跨引用：预期结果含 TC-xxx 或 0N-NN 他例编号
  4) 章/节计数：`（N 条）`与实际 TC 数不一致
  5) 政策键冲突：调用 policy_key_scan；hard/name-redefined 计硬性，intentional 计告警
  5b) 章预算：章实际条数 vs BRIEF 目标区间（超上限 1.5 倍或低于下限 3 条→告警）
  5c) 术语：判重键不得写成八键/九键/六键；合并键不得写成六维/六键（告警）
检查项（告警 → 默认不拦，--strict 时拦）：
  6) 机制括号：前置/预期含（数值框/左开右闭/按段/幂等/置历史/…）解释性括号
  7) 导出列数：累计/扣款/使用记录 邻近"列"的数字与既定 18/29/7 不一致
  8) policy_key_scan 的 intentional 冲突（判重/副本/预置类可解释）

用法：
  python fix_regress.py --book <成册.md> --chapter-dir <分章目录> [--pre _PRE.md] [--intro _导语.md] [--footer _修改记录.md] [--strict] [--json]
  python fix_regress.py --selftest
退出码：0=无硬性；1=有硬性（--strict 时告警也算）；2=输入错误。
"""
import argparse
import glob
import io
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
try:
    import policy_key_scan as pks
except Exception:  # pragma: no cover
    pks = None

POLLUTE_RE = re.compile(r"\bQ\d{1,2}\b|\bN\d{1,2}\b|\bR-\d{1,2}\b|§|依据需求原文|拍板")
# 2026-12-16 修：裸 `NN-NN` 会把「机构 01-02」「批次 03-15」误判跨引用（实测硬性 FAIL）；加语境前缀约束
XREF_RE = re.compile(r"TC-[A-Za-z0-9-]+|(?:见|同|参照|参见|参考)\s*0[1-8]-\d{2}(?![0-9])")
MECH_RE = re.compile(r"（[^）]{0,80}(数值框|左开右闭|按段独立|按段|幂等|置历史|逻辑删除|不补零|四舍五入|机制|start<|≤end|按政策\+段)[^）]{0,80}）")
EXPORT_RE = re.compile(r"(累计|扣款|使用记录)[^。；\n]{0,18}?(\d+)\s*列")
EXPORT_EXPECT = {"累计": 18, "扣款": 29, "使用记录": 7}
TC_SPLIT = re.compile(r"(?m)^####\s+(?:~~)?(TC-[A-Za-z0-9-]+)(?:~~)?\s+(.*?)\s*（(P[0-3])）(?:~~)?(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$")
CELL_RE = re.compile(r"(?m)^\|\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*\|\s*(.*?)\s*\|\s*$")


def _read(p):
    return io.open(p, encoding="utf-8-sig", errors="replace").read()


def check_bom(paths):
    bad = []
    for p in paths:
        if p and os.path.isfile(p):
            with open(p, "rb") as f:
                if f.read(3) == b"\xef\xbb\xbf":
                    bad.append(p)
    return bad


def iter_blocks(text):
    for m in TC_SPLIT.finditer(text):
        start = m.end()
        nxt = TC_SPLIT.search(text, start)
        block = text[start:nxt.start() if nxt else len(text)]
        yield m.group(1), m.group(2), m.group(3), block, dict(CELL_RE.findall(block))


def check_counts(text):
    errs = []
    chapters = list(re.finditer(r"(?m)^##\s+([一二三四五六七八九十百零〇\d]+)、(.*?)（(\d+)\s*条）(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$", text))
    for i, m in enumerate(chapters):
        nxt = re.search(r"(?m)^##\s+", text[m.end():])
        end = m.end() + nxt.start() if nxt else len(text)
        actual = len(re.findall(r"(?m)^####\s+TC-", text[m.end():end]))
        if int(m.group(3)) != actual:
            errs.append("章 %s 声明 %s 条、实际 %d 条" % (m.group(1), m.group(3), actual))
    sections = list(re.finditer(r"(?m)^###\s+(\d{2}\.\d+(?:\.\d+)?)", text))
    # 章范围（用于判断小节是否在"索引/回归集/非用例"章内）
    chapter_spans = []
    for cm_ in re.finditer(r"(?m)^##\s+([一二三四五六七八九十百零〇\d]+)、(.*)$", text):
        nxt = re.search(r"(?m)^##\s+", text[cm_.end():])
        chapter_spans.append((cm_.start(), cm_.end() + nxt.start() if nxt else len(text),
                              cm_.group(1), cm_.group(2)))
    for i, m in enumerate(sections):
        num = m.group(1)  # 如 14.1 / 14.1.1
        # 2026-12-17：父节（14.1）的实际条数应包含子节（14.1.1/14.1.2…）——
        # 两段号父节范围到下一个非子节（14.2）；子节范围到下一个节
        end = len(text)
        for j in range(i + 1, len(sections)):
            nxt_num = sections[j].group(1)
            if nxt_num == num or nxt_num.startswith(num + "."):
                continue
            end = sections[j].start()
            break
        nxt_ch = re.search(r"(?m)^##\s+", text[m.end():end])
        if nxt_ch:
            end = m.end() + nxt_ch.start()
        line_end = text.find("\n", m.start())
        line = text[m.start():line_end]
        # 2026-12-17：索引/统计类小节（非用例，如 12.24 优化回归集 17.x）跳过条数核对——
        # 节头声明的"（N 条）"是索引计数、不是本小节 TC 数（配送 888 册 6 处假失败实证）；
        # 判定两级：①章标题含 索引/回归集/非用例/统计 ②节标题含索引类关键词
        chap_title = next((t for (s, e, _, t) in chapter_spans if s <= m.start() < e), "")
        if re.search(r"索引|回归集|非用例|统计", chap_title) or \
           re.search(r"索引|总表|统计|版本归属|执行顺序|边界|口径|待补", line):
            continue
        cm = re.search(r"（(\d+)\s*条", line)
        if not cm:
            continue
        tc_lines = re.findall(r"(?m)^####\s+TC-.*$", text[m.end():end])
        if "有效" in line:   # 声明「N 条有效」时排除墓碑条（~~ 失效）
            tc_lines = [x for x in tc_lines if "~~" not in x]
        actual = len(tc_lines)
        if int(cm.group(1)) != actual:
            errs.append("节 %s 声明 %s 条、实际 %d 条" % (m.group(1), cm.group(1), actual))
    return errs

def check_crlf(paths):
    bad = []
    crlf = bytes([13, 10])
    for p in paths:
        if p and os.path.isfile(p):
            with open(p, "rb") as f:
                if crlf in f.read():
                    bad.append(p)
    return bad


def check_budget(brief_path, text):
    """章实际条数 vs BRIEF 目标区间：超上限 1.5 倍或低于下限 3 条→告警。"""
    warns = []
    if not brief_path or not os.path.isfile(brief_path):
        return warns
    brief = _read(brief_path)
    targets = {}
    for m in re.finditer(r"(?m)^\|\s*(\d{2})\s*\|[^|]*\|[^|]*\|[^|]*\|\s*(\d+)\s*[~\-]\s*(\d+)\s*\|", brief):
        targets[m.group(1)] = (int(m.group(2)), int(m.group(3)))
    chapters = list(re.finditer(r"(?m)^##\s+([一二三四五六七八九十百零〇\d]+)、(.*?)（(\d+)\s*条）(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$", text))
    for i, m in enumerate(chapters):
        end = chapters[i + 1].start() if i + 1 < len(chapters) else len(text)
        actual = len(re.findall(r"(?m)^####\s+TC-", text[m.end():end]))
        ch = m.group(1)
        if ch in targets:
            lo, hi = targets[ch]
            if actual > hi * 1.5:
                warns.append("章 %s 实际 %d 条，超 BRIEF 上限 %d 的 1.5 倍（覆盖膨胀，复核是否拆章/去重）" % (ch, actual, hi))
            elif actual < lo - 3:
                warns.append("章 %s 实际 %d 条，低于 BRIEF 下限 %d（覆盖不足嫌疑）" % (ch, actual, lo))
    return warns


def check_terms(text):
    warns = []
    nl = chr(10)
    for m in re.finditer("判重[^。；" + nl + "]{0,10}(八键|九键|六键)", text):
        warns.append("术语：判重键写成『%s』（应为六维，九键仅指导入合并键）" % m.group(0)[:24])
    for m in re.finditer("(八键|九键)[^。；" + nl + "]{0,10}判重", text):
        warns.append("术语：『%s』与判重键混用（九键仅指导入合并键）" % m.group(0)[:24])
    for m in re.finditer("合并键[^。；" + nl + "]{0,10}(六维|六键)", text):
        warns.append("术语：合并键写成『%s』（应为九键）" % m.group(0)[:24])
    return warns


def check_text(text):
    hard, warn = [], []
    # 四格污染 + 跨引用 + 机制括号
    for tc, title, _prio, _block, cells in iter_blocks(text):
        four = " ".join([title] + [cells.get(k, "") for k in ("前置条件", "操作步骤", "预期结果", "测试方法")])
        m = POLLUTE_RE.search(four)
        if m:
            hard.append("%s 四格含编号/溯源『%s』" % (tc, m.group(0)))
        exp = cells.get("预期结果", "")
        m = XREF_RE.search(exp)
        if m:
            hard.append("%s 预期跨引用『%s』" % (tc, m.group(0)))
        for k in ("前置条件", "预期结果"):
            m = MECH_RE.search(cells.get(k, ""))
            if m:
                warn.append("%s %s 机制括号『%s』" % (tc, k, m.group(0)[:40]))
    # 章/节计数
    hard += check_counts(text)
    # 导出列数
    for m in EXPORT_RE.finditer(text):
        page, num = m.group(1), int(m.group(2))
        if page in EXPORT_EXPECT and num != EXPORT_EXPECT[page]:
            warn.append("导出列数：%s写 %d 列（既定 %d）『%s』" % (page, num, EXPORT_EXPECT[page], m.group(0)[:50]))
    return hard, warn


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--chapter-dir")
    ap.add_argument("--pre")
    ap.add_argument("--intro")
    ap.add_argument("--footer")
    ap.add_argument("--brief")
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.book or not os.path.isfile(a.book):
        print("[ERROR] --book 不存在")
        return 2
    chapters = [p for p in sorted(glob.glob(os.path.join(a.chapter_dir or "", "*.md"))) if not os.path.basename(p).startswith("_")] if a.chapter_dir else []
    files = [a.book, a.pre, a.intro, a.footer] + chapters
    bom = check_bom(files)
    # 成册由组装脚本生成（现已写 LF）；CRLF 只查分章源与随行文件
    # 2026-12-17：质疑/报告/BRIEF 等非分章源文件不参与 CRLF 检查（工具产物，非用例源）
    crlf_chapters = [c for c in chapters if not re.search(r"质疑|报告|BRIEF|_导语|_PRE|_修改记录", os.path.basename(c))]
    crlf = check_crlf([a.pre, a.intro, a.footer] + crlf_chapters)
    text = _read(a.book)
    hard, warn = check_text(text)
    for p in bom:
        hard.append("BOM：%s" % os.path.basename(p))
    for p in crlf:
        hard.append("CRLF：%s" % os.path.basename(p))
    warn += check_budget(a.brief, text)
    warn += check_terms(text)
    # 政策键冲突
    if pks:
        issues, unparsed, _n = pks.scan_book(a.book)
        for lv, x, y in issues:
            msg = "政策键 %s：%s × %s" % (lv, pks._fmt(x), pks._fmt(y))
            (hard if lv in ("hard", "name-redefined") else warn).append(msg)
        if unparsed:
            warn.append("政策键未解析 %d 处（字段/区间不全）" % len(unparsed))
    else:
        warn.append("policy_key_scan 不可用，跳过政策键检查")
    if a.json:
        print(json.dumps({"hard": hard, "warn": warn, "bom": bom}, ensure_ascii=False, indent=1))
    else:
        print("=== 修复回归包（只报不改）===")
        print("硬性 %d 项；告警 %d 项" % (len(hard), len(warn)))
        for x in hard:
            print("[FAIL] " + x)
        for x in warn:
            print("[WARN] " + x)
        print("结论：%s" % ("全绿" if not hard and not (a.strict and warn)
                          else "需修 %d 项%s" % (len(hard) + (len(warn) if a.strict else 0),
                                                "（含告警）" if a.strict else "")))
    if hard or (a.strict and warn):
        return 1
    return 0


# ---------- selftest ----------
GOOD = """# 样例册

## 01、样例章（1 条）

### 01.1 样例节（1 条）

#### TC-QP1-01 样例（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 TESTHLA01（被考核机构=陆潇雷寄件网点一直营(220303)，考核来源=寄件网点，考核机构=陆潇雷寄件分拨中心(220302)，剔除目的分拨=空，产品类型=全部，考核维度=重量，生效区间=执行后第1日至执行后第10日） |
| 操作步骤 | 1. 查看 |
| 预期结果 | 1. 有数据 |
| 判断依据 | 样例（源：域标准 §1） |
| 测试方法 | 场景法 |
"""

BAD = GOOD.replace("## 01、样例章（1 条）", "## 01、样例章（3 条）", 1).replace(
    "| 预期结果 | 1. 有数据 |",
    "| 预期结果 | 1. 见 03-02 的列序（数值框负值归零） |") + """
### 01.2 样例节二（1 条）

#### TC-QP1-02 样例二（P0）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 政策 TESTHLA02（被考核机构=陆潇雷寄件网点一直营(220303)，考核来源=寄件网点，考核机构=陆潇雷寄件分拨中心(220302)，剔除目的分拨=空，产品类型=全部，考核维度=重量，生效区间=执行后第5日至执行后第20日） |
| 操作步骤 | 1. 查看 |
| 预期结果 | 1. 累计导出 17 列 |
| 判断依据 | 样例（源：域标准 §1） |
| 测试方法 | 场景法 |

判重八键示例
"""


def selftest():
    import tempfile
    ok = True
    tmp = tempfile.mkdtemp(prefix="fxr_")
    good = os.path.join(tmp, "good.md")
    io.open(good, "w", encoding="utf-8").write(GOOD)
    hard, warn = check_text(_read(good))
    # GOOD 内部有同键重叠（HLA01 只有一条，无冲突）；章/节计数应一致
    g = (len(hard) == 0)
    print("  %s 正常样例：hard=%d（应 0）" % ("✓" if g else "✗", len(hard)))
    ok = ok and g
    bad = os.path.join(tmp, "bad.md")
    data = BAD.encode("utf-8").replace(bytes([10]), bytes([13, 10]))
    with open(bad, "wb") as f:
        f.write(bytes([239, 187, 191]) + data)
    hard2, warn2 = check_text(_read(bad))
    hard2 += ["BOM"] if check_bom([bad]) else []
    hard2 += ["CRLF"] if check_crlf([bad]) else []
    warn2 += check_terms(_read(bad))
    cond = (len(hard2) >= 4 and len(warn2) >= 3)
    print("  %s 坏样例：hard=%d（应≥4：计数/跨引用/BOM/CRLF）warn=%d（应≥3：括号/导出/术语）" %
          ("✓" if cond else "✗", len(hard2), len(warn2)))
    ok = ok and cond
    print("[%s] fix_regress selftest %s" % ("GREEN" if ok else "RED", "全过" if ok else "有失败项"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
