# -*- coding: utf-8 -*-
"""anchor_check.py — 用例册锚点一致性预检（v1 2026-12-14·只报不改）

用途：在门禁 A/B 之前，把用例里的“表名/字段名/机构编码”与 PRE、理解说明、基础数据做一次
机械比对，输出“来源中找不到的锚点”清单。**只做一致性，不证明业务正确**；P0 断言仍须回源码/DB 核验。

用法：
  python anchor_check.py --book <成册.md> --pre <_PRE.md> --understanding <理解说明.md> \
        [--base-data <基础信息.md>] [--json] [--strict] [--show 40]
  python anchor_check.py --chapter-dir <分章目录> --pre ... [--json]
  python anchor_check.py --selftest

退出码：0=无硬锚点（或非 strict）；1=strict 且有未核实锚点；2=参数/文件错。
"""
import argparse, glob, io, json, os, re, sys

TC_RX = re.compile(r"^####\s+(TC-[A-Za-z0-9-]+)\s+(.+?)（P[0-3]）", re.M)
TABLE_RX = re.compile(r"(?:(?:pasdb|pbsdb)\.)?(t_[a-z0-9_]{4,})", re.I)
FIELD_RX = re.compile(r"`([a-zA-Z][a-zA-Z0-9_]{3,})`")
ORG_RX = re.compile(r"(?<![\d.])(\d{6,7})(?![\d.])")
ORG_EXCLUDE = {"9999999", "10000000", "99999999"}

def read(p):
    return io.open(p, encoding="utf-8-sig").read() if p and os.path.isfile(p) else ""

def load_book(book, chapter_dir):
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
            yield m.group(1), b

def extract(body):
    tables = set(x.lower() for x in TABLE_RX.findall(body))
    fields = set()
    for x in FIELD_RX.findall(body):
        if not x.lower().startswith("t_"):
            fields.add(x)
    orgs = set(x for x in ORG_RX.findall(body) if x not in ORG_EXCLUDE)
    return tables, fields, orgs

def check(book_text, ref_text):
    issues = []
    ref_l = ref_text.lower()
    for tc, body in blocks(book_text):
        tables, fields, orgs = extract(body)
        for t in sorted(tables):
            if t.lower() not in ref_l:
                issues.append({"tc": tc, "kind": "table", "anchor": t, "snippet": t})
        for f in sorted(fields):
            if f.lower() not in ref_l:
                issues.append({"tc": tc, "kind": "field", "anchor": f, "snippet": f})
        for o in sorted(orgs):
            if o not in ref_text:
                issues.append({"tc": tc, "kind": "org", "anchor": o, "snippet": o})
    return issues

def selftest():
    ref = "t_pas_account account_owner_name 220303 610203 999999"
    book = "#### TC-X-01 测试（P0）\n| 前置条件 | 220303 |\n| 操作步骤 | 查 t_pas_account.account_owner_name |\n| 预期结果 | 见 t_missing_table 与 999998 |\n"
    iss = check(book, ref)
    kinds = {(i["kind"], i["anchor"]) for i in iss}
    assert ("table", "t_missing_table") in kinds, kinds
    assert ("org", "999998") in kinds, kinds
    assert not any(i["anchor"] == "220303" for i in iss)
    print("[SELFTEST] OK")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--chapter-dir")
    ap.add_argument("--pre")
    ap.add_argument("--understanding")
    ap.add_argument("--base-data")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--show", type=int, default=40)
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        selftest(); return
    if a.book and not os.path.isfile(a.book):
        print("[ERROR] 册不存在：%s" % a.book)
        sys.exit(2)
    try:
        book = load_book(a.book, a.chapter_dir)
    except SystemExit:
        raise
    # 2026-12-16 堵 fail-open：输入为空时原来 rc=0「命中 0 条」，等同门禁没跑
    if not book.strip():
        print("[ERROR] 输入为空（%s）——锚点无从比对，判输入错而不是全绿" % (a.book or a.chapter_dir))
        sys.exit(2)
    ref = "\n".join(read(p) for p in (a.pre, a.understanding, a.base_data))
    if not ref.strip():
        print("[WARN] 未提供 --pre/--understanding/--base-data，锚点无法比对（记 BLOCKED，不阻塞 A/B）")
    iss = check(book, ref) if ref.strip() else []
    if a.json:
        print(json.dumps({"ok": not iss, "count": len(iss), "issues": iss}, ensure_ascii=False, indent=1))
    else:
        print("=== 锚点一致性预检（只报不改）===")
        for i in iss[:a.show]:
            print("[未核实] %s %s: %s" % (i["tc"], i["kind"], i["anchor"]))
        if len(iss) > a.show:
            print("… 另有 %d 条" % (len(iss) - a.show))
        print("命中：%d 条%s" % (len(iss), "（strict 下退出码 1）" if a.strict and iss else ""))
    sys.exit(1 if (a.strict and iss) else 0)

if __name__ == "__main__":
    main()
