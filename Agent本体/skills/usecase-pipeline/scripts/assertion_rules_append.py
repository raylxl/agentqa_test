# -*- coding: utf-8 -*-
"""断言规则库自动追加：从质疑 A/B 报告采集"内容损失/缺口"→校验→追加到域规则库。

用法：
  python -X utf8 assertion_rules_append.py --report <A/B报告.md> --domain <assertion_rules.<域>.json> \
      --chapter-dir <分章目录> [--write] [--json]
- 默认 dry-run 只报候选；--write 追加（自动备份 .bak_<时间戳>）
- 采集源：报告里的缺口汇总表（| # | 缺口描述 | 归属章 | ... | 优先级 |）与 [WEAK]/[FAIL] 行
- 校验：候选 pattern 必须在当前章节文本出现 >=1 次（证明修复已落地），否则报"待修"不追加
- 去重：pattern 与既有规则完全相同则跳过
"""
import argparse
import io
import json
import os
import re
import sys
import time

QUOTE_RX = re.compile(r'[“"「]([^”"」]{2,40})[”"」]')
CHAP_RX = re.compile(r'\b(?:CZ|QK|QP|LQ|PKG|PBL|PIM|PQR|PSW|BILL|ADD|EDIT|AUD|COPY|DEL|LST|IMP|EXP|LOG|PERM|DET|CHG|MCH|TITLE|DETAIL|FIELD|HINT|DUP|WINDOW|FREQ|RSCOPE|ROLE|RTEXT|CROSS|REG)\b')


def chapter_texts(chapter_dir):
    texts = {}
    for fn in sorted(os.listdir(chapter_dir)):
        if not fn.endswith(".md") or fn.startswith("_"):
            continue
        m = re.match(r"^(\d+)_([A-Za-z0-9]+)(?:_[^/]*)?\.md$", fn)
        if m:
            texts[m.group(2)] = io.open(os.path.join(chapter_dir, fn), encoding="utf-8").read()
            continue
        m2 = re.match(r"^(s[A-Za-z0-9]+)(?:_[^/]*)?\.md$", fn)
        if m2:
            texts[m2.group(1)] = io.open(os.path.join(chapter_dir, fn), encoding="utf-8").read()
    return texts


def parse_report(report_path):
    """抽缺口行：Markdown 表格含"缺口/missing/downgraded/changed/弱"的行 + [WEAK]/[FAIL] 行。"""
    rows = []
    for line in io.open(report_path, encoding="utf-8-sig"):
        s = line.strip()
        if not s:
            continue
        if s.startswith("[WEAK]") or s.startswith("[FAIL]"):
            rows.append(s)
            continue
        # 表格行：| # | 缺口描述 | 归属章 | ... | 优先级 | ... |
        if s.startswith("|") and s.count("|") >= 4:
            cells = [c.strip() for c in s.strip("|").split("|")]
            joined = " ".join(cells)
            if re.search(r"缺口|缺失|弱|missing|downgraded|changed|双结论|英文键名|DB|路由括号|须断言|应断言|G\d+|W\d+", joined) and not re.match(r"^[-:\s]+$", cells[0]):
                rows.append(s)
    return rows


def extract_candidates(rows, texts):
    """从缺口行抽 pattern 候选：引号短语优先；无引号短语时取"须断言/应断言/禁"后的核心词。"""
    cands = []
    for row in rows:
        # 表格行取第 2 列（缺口描述）；自由行取整行
        if row.startswith("|"):
            cells = [c.strip() for c in row.strip("|").split("|")]
            desc = cells[1] if len(cells) > 1 else row
        else:
            desc = row
        chap = None
        m = CHAP_RX.search(desc)
        if m:
            chap = m.group(0)
        # 优先级
        sev = None
        mp = re.search(r"\b(P[0-3])\b", desc)
        if mp:
            sev = mp.group(1)
        phrases = QUOTE_RX.findall(desc)
        if not phrases:
            # 兜底：抽"须断言X" / "应断言X" / "禁X" 之后 6~20 字
            mm = re.search(r"(?:须断言|应断言|须有|禁)([^，。；|]{4,24})", desc)
            if mm:
                phrases = [mm.group(1).strip()]
        ASSERT_KW = re.compile(r'断言|显示|提示|置灰|为空|一致|不变|不出现|仅|只|须|应|禁|不落|不生成|无')
        GENERIC = re.compile(r'^(账单日期|账单金额|金额|状态|日期|时间|机构|网点|账号|编码|名称|备注|创建人)$')
        for ph in phrases:
            ph = ph.strip()
            if len(ph) < 2 or GENERIC.match(ph):
                continue
            # 质量过滤：含断言关键词 或 长度>=6（避免把 UI 标签当断言）
            if not (ASSERT_KW.search(ph) or len(ph) >= 6):
                continue
            cnt = sum(t.count(ph) for t in texts.values())
            cands.append({"pattern": ph, "chapter": chap or "*", "severity": sev or "P1",
                          "desc": desc[:120], "in_book": cnt})
    # 去重（pattern 相同保留第一条）
    seen, out = set(), []
    for c in cands:
        if c["pattern"] in seen:
            continue
        seen.add(c["pattern"])
        out.append(c)
    return out


def main():
    ap = argparse.ArgumentParser(description="断言规则库自动追加")
    ap.add_argument("--report", required=True)
    ap.add_argument("--domain", required=True)
    ap.add_argument("--chapter-dir", required=True)
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    for p in (a.report, a.domain):
        if not os.path.isfile(p):
            print(f"[ERROR] 文件不存在：{p}", file=sys.stderr)
            sys.exit(2)
    if not os.path.isdir(a.chapter_dir):
        print(f"[ERROR] 目录不存在：{a.chapter_dir}", file=sys.stderr)
        sys.exit(2)

    texts = chapter_texts(a.chapter_dir)
    rows = parse_report(a.report)
    cands = extract_candidates(rows, texts)
    domain = json.load(io.open(a.domain, encoding="utf-8-sig"))
    existing = {r["pattern"] for r in domain.get("rules", [])}
    todo = [c for c in cands if c["in_book"] > 0 and c["pattern"] not in existing]
    pending = [c for c in cands if c["in_book"] == 0]

    result = {"report": a.report, "domain": a.domain, "parsed_rows": len(rows),
              "candidates": len(cands), "appendable": len(todo), "pending_fix": len(pending),
              "todo": todo, "pending": pending}
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=1))
    else:
        print("=== 断言规则库自动追加 ===")
        print(f"报告缺口行={len(rows)} 候选={len(cands)} 可追加={len(todo)} 待修(不在书里)={len(pending)}")
        for c in todo:
            print(f"  [APPEND] {c['severity']} {c['chapter']} 「{c['pattern']}」 in_book={c['in_book']}")
        for c in pending:
            print(f"  [待修]   {c['severity']} {c['chapter']} 「{c['pattern']}」 书中 0 次——先补断言再追加")

    if a.write and todo:
        bak = a.domain + ".bak_" + time.strftime("%Y%m%d_%H%M%S")
        io.open(bak, "w", encoding="utf-8", newline="\n").write(io.open(a.domain, encoding="utf-8").read())
        base = max((int(re.sub(r"\D", "", r["id"]) or 0) for r in domain.get("rules", []) if r["id"].startswith("AUTO-")), default=0)
        for i, c in enumerate(todo, 1):
            domain["rules"].append({
                "id": "AUTO-%d" % (base + i), "chapter": c["chapter"], "pattern": re.escape(c["pattern"]),
                "min": 1, "scope": "expected", "severity": c["severity"],
                "desc": c["desc"], "source": os.path.basename(a.report),
            })
        io.open(a.domain, "w", encoding="utf-8", newline="\n").write(json.dumps(domain, ensure_ascii=False, indent=1) + "\n")
        print(f"已追加 {len(todo)} 条（备份 {bak}）")
    elif a.write:
        print("无可追加项")
    sys.exit(0)


if __name__ == "__main__":
    main()
