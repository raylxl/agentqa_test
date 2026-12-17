#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""cert_audit.py — 完成证书「声称真实性」独立抽检（2026-12-17 立）

背景：cert_gate.py 查证书「在不在/字段有没有/轮次是否≥3」，但证书的声称内容是
challenger 自己写的、自己 grep 的——检查者不被检查。实证：12-11 9 本证书声称
补写用例、实际章文件缺 18 条（自我背书失实）。

本脚本只做**可机检的事实核对**（不重判内容对错——内容归门禁 A/B）：
  ① 证书必须存在，且过 cert_gate 同源判定：『预检结果』『质疑轮次』节非空有数值、
     轮次 ≥3 轮且含全量轮（复核 cert_gate 的 section_verdict / rounds_err）；
  ② 证书头部的总条数 / P0~P3 计数 与成册实文逐项对账（防数字抄错/成册漂移）；
  ③ 证书『三、修复记录』里点名的 TC 编号必须真实存在于分章源（或成册）——
     防「声称修了不存在的用例」或编号写错。
无判定的自由文本不做语义判断；抽不到声称项时只做①②并记 WARN（不误杀）。

用法：
  python -X utf8 cert_audit.py <用例册md> [--chapter-dir <分章目录>] [--cert <证书md>]
                               [--require-claims] [--allow-legacy] [--json]
  python -X utf8 cert_audit.py --selftest
  --require-claims：『修复记录』必须点到 TC 编号且全部存在（新册签发用；零 TC 声称即红）。
                   不加时零声称只 WARN——存量 51 份证书里 35 份未点 TC，不翻旧账。
退出码：0=通过（可含 WARN）；1=红（返 challenger 补证）；2=输入错。
"""
import argparse
import json
import re
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cert_gate  # noqa: E402  同源判定，避免两处漂移

TC_RX = re.compile(r"TC-[A-Za-z0-9]+-\d+")
HEAD_TC_RX = re.compile(r"^#{2,5}\s*(TC-[A-Za-z0-9]+-\d+)\b.*?(?:（|\()(P[0-3])(?:）|\))")
BOOK_TC_RX = re.compile(r"^#{2,5}\s*(TC-[A-Za-z0-9]+-\d+)\b")
HEAD_COUNT_RX = re.compile(r"\*\*(\d+)\s*条\*\*")
HEAD_PRI_RX = re.compile(r"P0\s*=\s*(\d+).*?P1\s*=\s*(\d+).*?P2\s*=\s*(\d+).*?P3\s*=\s*(\d+)")


def find_cert(book: Path):
    """按册名找证书：优先『完成证书/收敛证书』正式件，再取最高 _vN（防同目录『验证跑』等
    旁支证书按字典序被误选——2026-12-17 实测充值册目录同时有 v1~v5 与『验证跑_v1』）"""
    m = re.match(r"^(.*?)[_](?:测试用例|用例册|全流程场景用例)(?:_.+?)?[_]?v[\d.]+$", book.stem)
    prefix = (m.group(1) if m else book.stem)
    hits = list(book.parent.glob(f"{prefix}*证书*.md"))
    if not hits:
        return None
    def rank(p):
        name = p.stem
        official = 1 if ("完成证书" in name or "收敛证书" in name) else 0
        vm = re.search(r"_v(\d+)$", name)
        return (official, int(vm.group(1)) if vm else 0, p.stat().st_mtime)
    return sorted(hits, key=rank)[-1]


def book_tc_counts(book: Path):
    """成册实文的 (总条数, {P0..P3})；解析不到 TC 标题返回 None（老格式/横排册）"""
    cnt = {"P0": 0, "P1": 0, "P2": 0, "P3": 0}
    tot = 0
    for ln in book.read_text(encoding="utf-8", errors="replace").splitlines():
        m = HEAD_TC_RX.match(ln)
        if m:
            tot += 1
            cnt[m.group(2)] = cnt.get(m.group(2), 0) + 1
    return (tot, cnt) if tot else None


def source_tc_ids(chapter_dir, book: Path):
    """声称项存在性基线：给了 --chapter-dir 就扫分章源；否则只扫成册本身
    （不进 book.parent 扫其它册——同目录多册会把其它需求的 TC 算进来造成假绿）"""
    ids = set()
    if chapter_dir and Path(chapter_dir).is_dir():
        for f in sorted(Path(chapter_dir).glob("*.md")):
            for ln in f.read_text(encoding="utf-8", errors="replace").splitlines():
                m = BOOK_TC_RX.match(ln)
                if m:
                    ids.add(m.group(1))
    if not ids and book.is_file():
        for ln in book.read_text(encoding="utf-8", errors="replace").splitlines():
            m = BOOK_TC_RX.match(ln)
            if m:
                ids.add(m.group(1))
    return ids


def audit(book_path, cert_path=None, chapter_dir=None, require_claims=False):
    book = Path(book_path)
    if not book.is_file():
        raise ValueError("成册不存在：%s" % book)
    cert = Path(cert_path) if cert_path else find_cert(book)
    reds, warns, info = [], [], {}
    if not cert or not cert.is_file():
        return {"ok": False, "red": ["无完成证书（先过 usecase-challenger 签发；历史豁免走 cert_gate --allow-legacy）"],
                "warn": [], "info": {"cert": None}}

    text = cert.read_text(encoding="utf-8", errors="replace")
    info["cert"] = str(cert)

    # ① cert_gate 同源判定：预检结果 / 质疑轮次（含 ≥3 轮与全量轮）
    for name in ("预检结果", "质疑轮次"):
        e = cert_gate.section_verdict(text, name, "证书须含该节且写数值结论（见 certificate.tpl.md）")
        if e:
            reds.append(e)
    e = cert_gate.rounds_err(text)
    if e:
        reds.append(e)

    # ② 头部条数/优先级 vs 成册实文
    mc, mp = HEAD_COUNT_RX.search(text), HEAD_PRI_RX.search(text)
    actual = book_tc_counts(book)
    if actual:
        tot, cnt = actual
        info["book_counts"] = {"total": tot, **cnt}
        if mc and int(mc.group(1)) != tot:
            reds.append("证书声称总条数 %s ≠ 成册实文 %d" % (mc.group(1), tot))
        if mp:
            claimed = {"P0": int(mp.group(1)), "P1": int(mp.group(2)), "P2": int(mp.group(3)), "P3": int(mp.group(4))}
            info["cert_counts"] = claimed
            for k in ("P0", "P1", "P2", "P3"):
                if claimed[k] != cnt.get(k, 0):
                    reds.append("证书声称 %s=%d ≠ 成册实文 %d" % (k, claimed[k], cnt.get(k, 0)))
        if not mc and not mp:
            warns.append("证书头部未解析到条数/优先级行，跳过条数对账")
    else:
        warns.append("成册未解析到竖排 TC 标题（老格式/横排），跳过条数对账")

    # ③ 修复记录声称的 TC 必须真实存在
    claims_body = cert_gate.section_body(text, "修复记录")
    if claims_body is None:
        msg = "证书无『修复记录』节，跳过声称项存在性核对"
        (reds if require_claims else warns).append(msg + ("（--require-claims：新册必须可核对声称）" if require_claims else ""))
    else:
        claimed_ids = sorted(set(TC_RX.findall(claims_body)))
        known = source_tc_ids(chapter_dir, book)
        info["claimed_tc"] = claimed_ids
        info["known_tc"] = len(known)
        if not claimed_ids:
            msg = "『修复记录』未点到 TC 编号，无可核声称项（只验预检/轮次/条数）"
            (reds if require_claims else warns).append(msg + ("（--require-claims：新册必须列 TC 编号）" if require_claims else ""))
        elif not known:
            warns.append("分章源/成册未解析到 TC 标题，跳过声称项存在性核对")
        else:
            missing = [x for x in claimed_ids if x not in known]
            if missing:
                reds.append("证书声称涉及的 TC 不存在于分章源/成册：%s" % ", ".join(missing))

    return {"ok": not reds, "red": reds, "warn": warns, "info": info}


def render(r):
    L = ["[cert_audit] 完成证书声称真实性抽检（只核事实，不重判内容）"]
    L.append("  证书：%s" % (r["info"].get("cert") or "（无）"))
    if r["info"].get("claimed_tc") is not None:
        L.append("  声称 TC：%s（对比分章源/成册 TC %s 条）" % (", ".join(r["info"].get("claimed_tc") or []) or "无",
                                                   r["info"].get("known_tc")))
    for w in r["warn"]:
        L.append("  ⚠ WARN %s" % w)
    for e in r["red"]:
        L.append("  ✗ RED  %s" % e)
    L.append("  结论：[%s]" % ("OK 单" if r["ok"] else "RED 退回 challenger 补证"))
    return "\n".join(L)


def selftest():
    import tempfile
    tmp = Path(tempfile.mkdtemp(prefix="cert_audit_"))
    book = tmp / "财务需求2026_测试_测试用例_v1.md"
    book.write_text("# 测试（v1）\n\n#### TC-X-01 甲（P0）\n\n| 列 | 内容 |\n| --- | --- |\n\n"
                    "#### TC-X-02 乙（P1）\n\n| 列 | 内容 |\n| --- | --- |\n", encoding="utf-8")
    ch = tmp / "分章"; ch.mkdir()
    (ch / "01_X.md").write_text("#### TC-X-01 甲（P0）\n\n#### TC-X-02 乙（P1）\n", encoding="utf-8")
    cert = tmp / "财务需求2026_测试_用例完成证书_v1.md"
    base = ("# 证书\n> **交付物**：`财务需求2026_测试_测试用例_v1.md`——**2 条**（P0=1 / P1=1 / P2=0 / P3=0），1 章\n\n"
            "**预检结果**：脚本 15 项全绿（命中 0；清零 0）\n"
            "**质疑轮次**：轮1 全量（A/B）→ 轮2 全量（A/B）→ 轮3 聚焦\n\n"
            "## 三、修复记录（门禁 → 当轮根治）\n\n1. 硬性：TC-X-01 预期已修\n")
    cases = []
    cert.write_text(base, encoding="utf-8")
    cases.append(("合规证书", audit(book, cert, ch)["ok"] is True))
    cases.append(("--require-claims 合规（有点名 TC）", audit(book, cert, ch, True)["ok"] is True))
    cert.write_text(base.replace("TC-X-01 预期已修", "硬性全部闭环"), encoding="utf-8")
    cases.append(("--require-claims 零 TC 声称→红", audit(book, cert, ch, True)["ok"] is False))
    cases.append(("默认零 TC 声称→只 WARN", audit(book, cert, ch)["ok"] is True))
    cert.write_text(base, encoding="utf-8")
    cert.write_text(base.replace("**2 条**", "**3 条**"), encoding="utf-8")
    cases.append(("总分条数不符→红", audit(book, cert, ch)["ok"] is False))
    cert.write_text(base.replace("P1=1", "P1=2"), encoding="utf-8")
    cases.append(("优先级计数不符→红", audit(book, cert, ch)["ok"] is False))
    cert.write_text(base.replace("TC-X-01 预期已修", "TC-X-99 预期已修"), encoding="utf-8")
    cases.append(("声称不存在的 TC→红", audit(book, cert, ch)["ok"] is False))
    cert.write_text(base.replace("→ 轮2 全量（A/B）→ 轮3 聚焦", ""), encoding="utf-8")
    cases.append(("少于 3 轮→红", audit(book, cert, ch)["ok"] is False))
    cert.write_text(base.replace("**预检结果**：脚本 15 项全绿（命中 0；清零 0）\n", ""), encoding="utf-8")
    cases.append(("缺预检结果节→红", audit(book, cert, ch)["ok"] is False))
    bad = sum(1 for _n, ok in cases if not ok)
    for n, ok in cases:
        print(("PASS " if ok else "FAIL ") + n)
    print("---- %d/%d 通过 ----" % (len(cases) - bad, len(cases)))
    import shutil
    shutil.rmtree(tmp, ignore_errors=True)
    return 0 if bad == 0 else 1


def main():
    ap = argparse.ArgumentParser(prog="cert_audit", description="完成证书声称真实性独立抽检")
    ap.add_argument("book", nargs="?", help="用例册 md 路径")
    ap.add_argument("--cert", help="证书路径（默认按册名自动找最新）")
    ap.add_argument("--chapter-dir", help="分章源目录（默认册同目录）")
    ap.add_argument("--allow-legacy", action="store_true", help="历史证书：无证书/缺字段只 WARN（须报告注明）")
    ap.add_argument("--require-claims", action="store_true",
                    help="新册签发用：『修复记录』必须点到 TC 编号且全部存在，零声称即红")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        sys.exit(selftest())
    if not a.book:
        ap.error("给用例册路径，或 --selftest")
    try:
        r = audit(a.book, a.cert, a.chapter_dir, a.require_claims)
    except ValueError as e:
        print("[cert_audit] ERROR：%s" % e)
        sys.exit(2)
    if a.allow_legacy and not r["ok"]:
        print("[WARN] --allow-legacy：以下红项降级为提醒（须在报告注明旧证书/审计未过）")
        r = {"ok": True, "red": [], "warn": r["warn"] + r["red"], "info": r["info"]}
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=2))
    else:
        print(render(r))
    sys.exit(0 if r["ok"] else 1)


if __name__ == "__main__":
    main()
