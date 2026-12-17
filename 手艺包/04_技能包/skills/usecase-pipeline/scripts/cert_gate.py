#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""质疑证书存在性机器闸（2026-11-19 立·Mac 真机 C5 堵口：门禁全绿≠可交付，证书在才算）

背景：pipeline 规定"生成→自动接 challenger（质疑→修复→收敛→证书）→停"，但宿主降级
（WorkBuddy 无 hooks、技能触发不稳）时质疑步被跳过而结构/治理门禁照样全绿——
本闸把"证书文件存在"变成机器判据，堵"门禁全绿即交付"（首例：外部参考价 236 条未经质疑）。

用法：
  python cert_gate.py <用例册md路径> [--dir <证书目录，默认册同目录>] [--require-precheck-fields]
         [--require-rounds] [--require-coverage-parity] [--require-provenance] [--first-version] [--allow-legacy]
退出码：0=证书在；3=无证书（禁入执行段/交付）；2=参数/路径错
命名正本=真实签发形：<族前缀>_用例完成证书_v{N}.md（变体 …_完成证书_v1.md，如全流程场景册）；
族前缀=册名去掉 _测试用例/_用例册/_全流程场景用例_vN 尾段。
"""
import argparse
import re
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


PLACEHOLDER_RX = re.compile(r"\{\s*[^{}\n]{0,40}\}")       # { 待填 } / { 上一版已签发册 } 等模板占位
FIELD_END_RX = re.compile(r"^\s*(?:#{1,6}\s|\*\*[^*]+\*\*\s*[:：])")


def section_body(text, name):
    """取 name 所在标题/粗体字段的正文（含冒号后的尾巴），到下一个标题或粗体字段为止；无该节返回 None。
    2026-12-16：原来只判 `name in text`，106 字节空壳证书即可全绿——门禁必须读节内容。"""
    lines = text.splitlines()
    for i, ln in enumerate(lines):
        if name not in ln or not FIELD_END_RX.match(ln):
            continue
        buf = [ln.split(name, 1)[1].lstrip("*＊:： \t")]
        for nxt in lines[i + 1:]:
            if FIELD_END_RX.match(nxt):
                break
            buf.append(nxt.strip())
        return "\n".join(buf).strip()
    return None


def section_verdict(text, name, hint):
    """节内容可机检：存在 + 非空 + 无模板占位 + 含数值结论。None=通过，否则返回红字。"""
    body = section_body(text, name)
    if body is None:
        return f"缺『{name}』节——{hint}"
    if not body:
        return f"『{name}』节为空（只有标题，无结论）——{hint}"
    ph = PLACEHOLDER_RX.search(body)
    if ph:
        return f"『{name}』节仍是模板占位（{ph.group(0)}）——{hint}"
    if not re.search(r"\d", body):
        return f"『{name}』节无数值结论（{body[:30]}）——{hint}"
    return None


def rounds_err(text):
    """质疑轮次硬门（2026-12-17）：>=3 轮且含全量轮。防 4→3 轮制后把轮次砍到 2 轮或留空壳。
    轮标记两种写法：轮N / N 轮；取最大编号与不同轮号数。None=通过。
    例外（2026-12-17 充值 v5 实证）：**复签证书**（口径级回写、无增删用例，文内声明"复签"且
    轮次见前版证书）只做确认轮，不重复 3 轮——条数/声称仍由 cert_audit 对账，不在此拦。"""
    body = section_body(text, "质疑轮次")
    if body is None:
        return "缺『质疑轮次』节——须写轮1 全量/轮2 全量/轮3 聚焦的轮次链"
    if re.search(r"复签", text) and re.search(r"见《证书|轮次见|不复述", text):
        return None
    nums = {int(x) for x in re.findall(r"轮\s*(\d+)", body)} | {int(x) for x in re.findall(r"(\d+)\s*轮", body)}
    if len(nums) < 3 and (max(nums) if nums else 0) < 3:
        return f"『质疑轮次』少于 3 轮（只见轮号 {sorted(nums) or '无'}）——3 轮制底线：2 全量＋1 聚焦"
    if "全量" not in body:
        return "『质疑轮次』缺全量轮（须有轮1 全量 A/B）"
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("book", help="用例册 md 路径")
    ap.add_argument("--dir", help="证书查找目录（默认=册所在目录）")
    ap.add_argument("--allow-legacy", action="store_true", help="历史豁免册放行（只警告，须在报告注明）")
    ap.add_argument("--require-precheck-fields", action="store_true",
                    help="要求证书含『预检结果』『质疑轮次』字段（新册用；旧证书配 --allow-legacy）")
    ap.add_argument("--require-rounds", action="store_true",
                    help="要求『质疑轮次』>=3 轮且含全量轮（3 轮制底线；旧证书配 --allow-legacy）")
    ap.add_argument("--require-coverage-parity", action="store_true",
                    help="要求证书含『覆盖等价』结论（与上一版已签发册对比；新册用）")
    ap.add_argument("--require-provenance", action="store_true",
                    help="要求证书含『溯源』结论（每条 TC 出处索引；新册用）")
    ap.add_argument("--first-version", action="store_true",
                    help="首版无基线：证书注明『首版无基线』可豁免覆盖等价门")
    a = ap.parse_args()

    book = Path(a.book)
    if not book.is_file():
        print(f"[红] 册不存在：{book}")
        sys.exit(2)
    d = Path(a.dir).resolve() if a.dir else book.parent
    m = re.match(r"^(.*?)[_](?:测试用例|用例册|全流程场景用例)(?:_.+?)?[_]?v[\d.]+$", book.stem)
    prefix = (m.group(1) if m else book.stem).replace("[", "[[]").replace("*", "[*]").replace("?", "[?]")
    hits = list(d.glob(f"{prefix}*证书*.md"))
    if hits:
        # 2026-12-17：优先正式件（完成证书/收敛证书）并取最高 _vN——同目录若有『验证跑』等旁支证书，
        # 按字典序会误选（实测充值册 7 份证书选到 验证跑_v1），导致"有证书"判据失真
        def _rank(p):
            name = p.stem
            vm = re.search(r"_v(\d+)$", name)
            return (1 if ("完成证书" in name or "收敛证书" in name) else 0,
                    int(vm.group(1)) if vm else 0, p.stat().st_mtime)
        latest = sorted(hits, key=_rank)[-1]
        note = f"（共 {len(hits)} 份，最新 v{re.search(r'_v([\\d.]+)', latest.stem).group(1) if re.search(r'_v([\\d.]+)', latest.stem) else '?'}）" if len(hits) > 1 else ""
        if a.require_precheck_fields:
            text = latest.read_text(encoding="utf-8", errors="replace")
            errs = [e for e in (section_verdict(text, n, "新册须写预检 13 项全绿与质疑轮次（轮1全量/轮2全量/轮3聚焦）")
                                 for n in ("预检结果", "质疑轮次")) if e]
            if errs:
                if a.allow_legacy:
                    print("[WARN] %s——--allow-legacy 放行（须在报告注明旧证书）" % "；".join(errs))
                else:
                    print("[红] 证书 %s：%s；旧证书加 --allow-legacy" % (latest.name, "；".join(errs)))
                    sys.exit(4)
        if a.require_rounds:
            text = latest.read_text(encoding="utf-8", errors="replace")
            err = rounds_err(text)
            if err:
                if a.allow_legacy:
                    print("[WARN] %s——--allow-legacy 放行（须在报告注明旧证书）" % err)
                else:
                    print(f"[红] 证书 {latest.name}：{err}；旧证书加 --allow-legacy")
                    sys.exit(4)
        if a.require_coverage_parity:
            text = latest.read_text(encoding="utf-8", errors="replace")
            err = section_verdict(text, "覆盖等价", "新册须附与上一版已签发册的覆盖对比（基线册/缺失 P0P1/批准项/coverage_parity 退出码）")
            if err:
                if a.first_version and "首版无基线" in text:
                    print("[WARN] 首版无基线：覆盖等价门豁免（证书已注明）")
                elif a.allow_legacy:
                    print("[WARN] %s——--allow-legacy 放行（须在报告注明旧证书）" % err)
                else:
                    print(f"[红] 证书 {latest.name}：{err}；首版加 --first-version 并注明，旧证书加 --allow-legacy")
                    sys.exit(4)
        if a.require_provenance:
            text = latest.read_text(encoding="utf-8", errors="replace")
            err = section_verdict(text, "溯源", "新册须附 TC 出处索引且 provenance_check 硬性=0")
            if err:
                if a.allow_legacy:
                    print("[WARN] %s——--allow-legacy 放行（须在报告注明旧证书）" % err)
                else:
                    print(f"[红] 证书 {latest.name}：{err}；旧证书加 --allow-legacy")
                    sys.exit(4)
        print(f"[OK ] 完成证书：{latest.name}{note}")
        sys.exit(0)
    if a.allow_legacy:
        print(f"[WARN] 无证书，--allow-legacy 放行：{book.name}（须在测试报告注明未经独立质疑）")
        sys.exit(0)
    print(f"[红] {d} 下无『{prefix}*证书*.md』——生成方未经 usecase-challenger 独立质疑签发，禁入执行段/交付")
    print("     生成方不自证（pipeline 规定 go=生成→质疑→证书）；历史豁免册加 --allow-legacy 并注明")
    sys.exit(3)


if __name__ == "__main__":
    main()
