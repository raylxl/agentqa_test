# -*- coding: utf-8 -*-
"""R3_scan.py — 一用例一测试点/双结论/跨例引用机械扫描（v1 2026-12-14·只报不改）

与 md_casebook_lint（格式/派生链）和 assemble（Q 污染）去重：本脚本只补“内容级 R3”模式：
标题多结论、预期多结论、若则分支、记录实际/均判通过、跨例引用、指代未定义、正文 Q 污染。
只报不改；门禁 A/B 仍是权威。

用法：
  python R3_scan.py --book <成册.md> [--json] [--strict] [--show 40]
  python R3_scan.py --chapter-dir <分章目录> [...]
  python R3_scan.py --selftest
退出码：0=无命中（或非 strict）；1=strict 且有命中；2=参数错。
"""
import argparse, glob, io, json, os, re, sys

TC_RX = re.compile(r"^####\s+(TC-[A-Za-z0-9-]+)\s+(.+?)（P[0-3]）(.*)$", re.M)
FIELD_RX = re.compile(r"^\|\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*\|\s*(.*?)\s*\|\s*$", re.M)
NUM_RX = re.compile(r"(?:^|<br>)\s*\d+[.、]")
BRANCH_RX = re.compile(r"若[^。；<br>]{0,40}则")
DOUBLE_RX = re.compile(r"记录实际|以实际为准|均判通过|均属|或[^。；<br>]{0,20}均")
XREF_RX = re.compile(r"见\s*TC-|同上")
SERIAL_RX = re.compile(r"S\d|pay_seial_no|流水号|PRE-\d")
Q_RX = re.compile(r"Q\d+")
TAG_RX = re.compile(r"</?[A-Za-z][A-Za-z0-9]*(?:\s[^<>]{0,60})?/?>")
TITLE_TAIL_RX = re.compile(r"（P[0-3]）(.+)$")

def read(p):
    return io.open(p, encoding="utf-8-sig").read() if p and os.path.isfile(p) else ""

def load(book, chapter_dir):
    if book:
        return read(book)
    if chapter_dir:
        return "\n".join(read(p) for p in sorted([p for p in glob.glob(os.path.join(chapter_dir, "*.md")) if not os.path.basename(p).startswith("_")]))
    raise SystemExit("[ERROR] 需 --book 或 --chapter-dir")

def blocks(text):
    parts = re.split(r"(?=^####\s+TC-)", text, flags=re.M)
    for b in parts:
        m = TC_RX.search(b)
        if m:
            yield m.group(1), m.group(2), m.group(3), b

def scan(text):
    issues = []
    for tc, title, tail, body in blocks(text):
        fields = {k: v for k, v in FIELD_RX.findall(body)}
        pre, steps, exp = fields.get("前置条件", ""), fields.get("操作步骤", ""), fields.get("预期结果", "")
        # 标题尾标
        if tail.strip() and "〔已失效" not in tail:
            issues.append((tc, "标题优先级后带说明尾标", tail.strip()[:60]))
        # 预期多结论
        if len(NUM_RX.findall(exp)) > 1:
            issues.append((tc, "预期多结论（编号>1）", exp[:100]))
        # 若则 / 双结论
        for pat, name in ((BRANCH_RX, "若…则…条件分支"), (DOUBLE_RX, "双结论/观察替代断言")):
            m = pat.search(exp)
            if m:
                issues.append((tc, name, m.group(0)[:80]))
        # 跨例引用（只看标题/前置/步骤/预期；判断依据允许引用来源）
        m = XREF_RX.search("\n".join([title, pre, steps, exp]))
        if m:
            issues.append((tc, "跨例引用（见 TC/同上/同一笔）", m.group(0)))
        # 指代未定义
        if "该笔" in exp and not SERIAL_RX.search(body):
            issues.append((tc, "指代未定义（该笔无流水号指代）", "该笔"))
        # 正文 Q 污染（判断依据格除外）
        for name, val in (("标题", title), ("前置", pre), ("步骤", steps), ("预期", exp)):
            if Q_RX.search(val):
                issues.append((tc, "正文 Q 编号污染（%s）" % name, Q_RX.search(val).group(0)))
        # 格内反引号 / 非 br 标签 / 半角竖线
        for name, val in fields.items():
            if "`" in val:
                issues.append((tc, "格内反引号（%s）" % name, "`"))
            for m in TAG_RX.finditer(val):
                if m.group(0) not in ("<br>", "<br/>"):
                    issues.append((tc, "格内非法标签（%s）" % name, m.group(0)[:40]))
            if val.count("|") > 0:
                issues.append((tc, "格内半角竖线（%s）" % name, "|"))
        # 五字段空
        for k in ("前置条件", "操作步骤", "预期结果", "判断依据", "测试方法"):
            if k in fields and not fields[k].strip():
                issues.append((tc, "字段为空", k))
    return issues

def selftest():
    text = """#### TC-X-01 标题且第二结论（P0）
| 列 | 内容 |
| --- | --- |
| 前置条件 | 220303 |
| 操作步骤 | 1. 打开 |
| 预期结果 | 1. 成功（Q1）<br>2. 失败 |
| 判断依据 | 规则（源：Q1） |
| 测试方法 | 场景法 |
#### TC-X-02 干净（P1）
| 列 | 内容 |
| --- | --- |
| 前置条件 | 220303 |
| 操作步骤 | 1. 打开 |
| 预期结果 | 成功 |
| 判断依据 | 规则（源：理解说明 §1） |
| 测试方法 | 场景法 |
"""
    iss = scan(text)
    kinds = {i[1] for i in iss}
    assert any("多结论" in k for k in kinds), kinds
    assert any("Q 编号" in k for k in kinds), kinds
    print("[SELFTEST] OK")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--chapter-dir")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--show", type=int, default=40)
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        selftest(); return
    if not (a.book or a.chapter_dir):
        ap.error("--book 或 --chapter-dir 必填（或 --selftest）")
    if a.book and not os.path.isfile(a.book):
        print("[ERROR] 册不存在：%s" % a.book)
        sys.exit(2)
    text = load(a.book, a.chapter_dir)
    # 2026-12-16 堵 fail-open：输入不存在/为空时原来 rc=0「命中 0 条」，等同门禁没跑
    if not text.strip():
        print("[ERROR] 输入为空（%s）——R3 无从比对，判输入错而不是全绿" % (a.book or a.chapter_dir))
        sys.exit(2)
    iss = scan(text)
    if a.json:
        print(json.dumps({"ok": not iss, "count": len(iss),
                          "issues": [{"tc": t, "kind": k, "snippet": s} for t, k, s in iss]},
                         ensure_ascii=False, indent=1))
    else:
        print("=== R3 内容级预检（只报不改）===")
        for t, k, s in iss[:a.show]:
            print("[%s] %s | %s" % (t, k, s))
        if len(iss) > a.show:
            print("… 另有 %d 条" % (len(iss) - a.show))
        print("命中：%d 条%s" % (len(iss), "（strict 下退出码 1）" if a.strict and iss else ""))
    sys.exit(1 if (a.strict and iss) else 0)

if __name__ == "__main__":
    main()
