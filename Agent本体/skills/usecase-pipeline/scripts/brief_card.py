# -*- coding: utf-8 -*-
"""brief_card.py — 分章口径卡（2026-12-18 立）

背景：分章子代理被要求"只读本章＋BRIEF＋域标准"，但实际仍要翻 613 行理解说明找 Q 拍板、
翻 233 行域标准找 § 条款、翻治理 JSON 找风险描述——读得多、读得慢、还容易漏。本脚本把
**本章真正用得上的口径**摘成一页（≤5KB）随 prompt 派发，并在 `--check` 时校验每条引用
的行号真实存在（防止卡里出现幻觉条款）。

四块内容（每条都带 `（S<n> L<行>）` 溯源，解析不到的写 `[未解析，回源：…]`，不猜）：
  1) 本章出现的 Q 编号 → 理解说明/待产品确认清单的拍板行原文；
  2) 本章引用的 risk_id → 治理 `risks[]` 的描述与级别；
  3) 本章/BRIEF 引用的 § 条款 → 域标准（或理解说明）对应小节原文（截断）；
  4) `assertion_rules.<域>.json` 中 `chapter=="*"` 或本章前缀的规则。

用法：
  python brief_card.py --dir <线目录> --chapter 05 [--json]
  python brief_card.py --check --dir <线目录> --chapter 05
  python brief_card.py --selftest
退出码：0=写出/校验通过；1=--check 有断链；2=输入缺失
"""
import argparse, io, json, os, re, sys

from gen_fingerprint import resolve_inputs, chapter_files, read

CARD_LIMIT = 5000          # 字节；派发用，超了模型读它就失去意义
ALIAS_ROLES = ("understanding", "checklist", "domain_std", "governance", "assertion_rules", "brief")
Q_RX = re.compile(r"(?<![0-9])Q(\d+)(?![0-9])")
RISK_RX = re.compile(r"R-\d+(?:\.\d+)?-\d+")
SEC_RX = re.compile(r"§\s*([0-9]+(?:\.[0-9]+)*|[一二三四五六七八九十]+)")
HEAD_RX = re.compile(r"^(#{2,4})\s*(\d+(?:\.\d+)*|[一二三四五六七八九十]+)[、.．]?\s*(.*)$")
ALIAS_REF_RX = re.compile(r"（S(\d+) L(\d+)）")


def find_chapter(d, num):
    hits = [p for p in chapter_files(d) if os.path.basename(p).startswith(num + "_")]
    if not hits:
        hits = [p for p in chapter_files(d) if os.path.basename(p).split("_")[0] == num]
    return hits[0] if hits else None


def chapter_prefix(name):
    # 05_FIELD_xxx.md → FIELD；s0_公共前置.md → S0
    parts = os.path.splitext(os.path.basename(name))[0].split("_")
    return (parts[1] if len(parts) > 1 else parts[0]).upper()


def heading_index(path):
    """行号 → {节号: (行号, 标题)}；兼容 `### 10.1 标题`、`## 十、标题`。"""
    idx = {}
    for ln, line in enumerate(read(path).splitlines(), 1):
        m = HEAD_RX.match(line)
        if m:
            idx.setdefault(m.group(2), (ln, m.group(3).strip()))
    return idx


def section_body(lines, start, limit=170):
    """从标题下一行起取正文，到下一个同级或更高级标题止。"""
    lvl = len(lines[start - 1]) - len(lines[start - 1].lstrip("#"))
    out = []
    for line in lines[start:]:
        m = re.match(r"^(#{1,6})\s", line)
        if m and len(m.group(1)) <= lvl:
            break
        if line.strip():
            out.append(line.strip())
        if sum(len(x) for x in out) > limit:
            break
    text = " ".join(out)
    return text[:limit] + ("…" if len(text) > limit else "")


_MEMO = {}

def line_of(path, needle):
    """needle 首次出现的 1-based 行号；找不到 0（卡片里就不写行号）。"""
    if not path or not os.path.isfile(path):
        return 0
    if path not in _MEMO:
        _MEMO[path] = read(path).splitlines()
    for i, line in enumerate(_MEMO[path], 1):
        if needle in line:
            return i
    return 0


def pick_q_lines(path, nums, max_per=1):
    """按 Q 编号挑最像"拍板结论"的行：表格里的 Q 行 > 含选项/拍板字样 > 其余；
    开头的 `>` 状态/编制原则行只顺带提了 Q，排最后。"""
    if not path or not os.path.isfile(path):
        return {}
    lines = read(path).splitlines()
    res = {}
    for n in nums:
        rx = re.compile(r"(?<![0-9])Q%d(?![0-9])" % n)
        row = re.compile(r"\|\s*\**Q%d(?:-[A-Z0-9]+)?\s*[\|（(]" % n)
        cand = []
        for i, line in enumerate(lines, 1):
            if not rx.search(line):
                continue
            s = 0
            if line.lstrip().startswith(">"):
                s -= 5
            if row.search(line):
                s += 5
            if re.search(r"拍板|已答|＝|=|→|->", line):
                s += 2
            cand.append((-s, i, line.strip()))
        cand.sort()
        res[n] = [(i, text) for _s, i, text in cand[:max_per]]
    return res


def build(d, num):
    d = os.path.abspath(d)
    ch = find_chapter(d, num)
    if not ch:
        print("[ERROR] 分章目录无 %s_ 章：%s" % (num, d), file=sys.stderr)
        raise SystemExit(2)
    inputs = resolve_inputs(d)
    paths = inputs["paths"]
    alias = {r: i + 1 for i, r in enumerate(r for r in ALIAS_ROLES if r in paths)}
    rev = {v: k for k, v in alias.items()}

    def ref(role, ln):
        return "（S%d L%d）" % (alias[role], ln) if role in alias and ln else ""

    body = read(ch)
    brief = read(os.path.join(d, "_BRIEF.md")) if os.path.isfile(os.path.join(d, "_BRIEF.md")) else ""
    out = ["# 口径卡 · 章 %s（%s）" % (num, os.path.basename(ch)), ""]

    src = ["源：" + "；".join("S%d=`%s`" % (alias[r], os.path.basename(paths[r]))
                             for r in ALIAS_ROLES if r in paths)]
    for r in inputs["unresolved"]:
        if r in ("requirement", "seed"):
            continue
        src.append("未纳入：%s（BRIEF/定位结论 未给路径，不猜）" % r)
    out += ["> " + "；".join(src), ""]

    # ④ 先算好并预留预算：四块里这块最短，被截掉最伤（子代理靠它决定断言强度）
    rules, rule_lines = [], []
    ap = paths.get("assertion_rules")
    if ap and os.path.isfile(ap):
        try:
            rules = json.load(io.open(ap, encoding="utf-8-sig")).get("rules") or []
        except Exception as e:
            rule_lines = ["> [断言规则 JSON 解析失败：%s]" % e, ""]
    pre = chapter_prefix(ch)
    mine = [r for r in rules if r.get("chapter") in ("*", pre) or str(r.get("chapter", "")).upper() == pre]
    if not rule_lines:
        rule_lines = ["## 四、断言规则（%d 条，含全册 * 规则）" % len(mine), ""]
        for r in mine:
            lim = []
            if r.get("min") is not None:
                lim.append("≥%s" % r["min"])
            if r.get("max") is not None:
                lim.append("≤%s" % r["max"])
            rule_lines.append("- **%s**（%s/%s%s）：%s｜`%s` %s" % (
                r.get("id"), r.get("chapter"), r.get("severity"), "，" + "/".join(lim) if lim else "",
                str(r.get("desc") or "")[:120], str(r.get("pattern") or "")[:60],
                ref("assertion_rules", line_of(ap, '"%s"' % r.get("id")))))
        rule_lines.append("")

    # ④ 的字节先扣掉，①②③ 只能花剩下的（含标题/源行约 300 字节余量）
    budget = max(CARD_LIMIT - len("\n".join(rule_lines).encode("utf-8")) - 300, 800)

    def add(lines):
        nonlocal budget
        for line in lines:
            b = len((line + "\n").encode("utf-8"))
            if b > budget:
                if budget > 0:
                    out.append("…（已截断，超 5KB 预算；回源查全量）")
                    budget = 0
                return
            out.append(line)
            budget -= b

    # ① Q 拍板
    qnums = sorted({int(n) for n in Q_RX.findall(body)})
    add(["## 一、本章 Q 拍板（%d 个）" % len(qnums), ""])
    if not qnums:
        add(["（本章无 Q 引用）", ""])
    for n in qnums:
        rows = []
        for role, cap in (("understanding", 1), ("checklist", 1)):
            for ln, text in (pick_q_lines(paths.get(role), [n], cap) or {}).get(n, []):
                if all(text != t for _r, _l, t in rows):
                    rows.append((role, ln, text))
        if not rows:
            add(["- **Q%d**：[未解析，回源：理解说明/待确认清单]" % n])
            continue
        for role, ln, text in rows:
            add(["- **Q%d**：%s %s" % (n, text[:120], ref(role, ln))])
    add([""])

    # ② risk_id
    gov = paths.get("governance")
    risks = {}
    if gov and os.path.isfile(gov):
        try:
            g = json.load(io.open(gov, encoding="utf-8-sig"))
            risks = {r.get("risk_id"): r for r in (g.get("risks") or []) if r.get("risk_id")}
        except Exception as e:
            add(["> [治理 JSON 解析失败：%s]" % e, ""])
    rids = []
    for rid in RISK_RX.findall(body):
        if rid not in rids:
            rids.append(rid)
    add(["## 二、本章风险（%d 个）" % len(rids), ""])
    for rid in rids:
        r = risks.get(rid)
        if not r:
            add(["- **%s**：[未解析，回源：_治理.json risks[]]" % rid])
        else:
            add(["- **%s**（%s）：%s %s" % (rid, r.get("level") or "?", str(r.get("description") or "")[:120],
                                           ref("governance", line_of(gov, '"%s"' % rid)))])
    add([""])

    # ③ 域标准条款
    stds = sorted({m for m in SEC_RX.findall(body + "\n" + brief)})
    add(["## 三、§ 条款原文（%d 处）" % len(stds), ""])
    if not stds:
        add(["（本章无 § 引用）", ""])
    for sec in stds:
        hits = []
        for role in ("domain_std", "understanding"):
            p = paths.get(role)
            if not p or not os.path.isfile(p):
                continue
            idx = heading_index(p)
            if sec in idx:
                hits.append((role, p, idx[sec]))
                break
        if not hits:
            add(["- **§%s**：[未解析，回源：域标准/理解说明]" % sec])
            continue
        role, p, (ln, title) = hits[0]
        lines = read(p).splitlines()
        add(["- **§%s %s**：%s %s" % (sec, title[:60], section_body(lines, ln), ref(role, ln))])
    add([""])

    # ④ 断言规则（字节已从预算里扣掉，直接落）
    out.extend(rule_lines)
    return "\n".join(out)


def do_gen(a):
    d = os.path.abspath(a.dir)
    text = build(d, a.chapter)
    out = os.path.join(d, "_口径卡_%s.md" % a.chapter)
    io.open(out, "w", encoding="utf-8", newline="\n").write(text)
    size = len(text.encode("utf-8"))
    print("[口径卡] %s → %s（%d 字节）" % (a.chapter, os.path.basename(out), size))
    if size > CARD_LIMIT + 400:   # 上限是软预算，超出说明 add() 的截断没生效
        print("[WARN] 口径卡超过 5KB：%d" % size, file=sys.stderr)
    if a.json:
        print(text)
    return 0


def do_check(a):
    d = os.path.abspath(a.dir)
    p = os.path.join(d, "_口径卡_%s.md" % a.chapter)
    if not os.path.isfile(p):
        print("[ERROR] 口径卡不存在：%s（先不带 --check 生成）" % p, file=sys.stderr)
        return 2
    text = read(p)
    m = re.search(r"^> 源：(.*)$", text, re.M)
    if not m:
        print("[ERROR] 口径卡缺 `> 源：` 别名行", file=sys.stderr)
        return 2
    alias = {}
    for part in m.group(1).split("；"):
        am = re.match(r"S(\d+)=`([^`]+)`", part.strip())
        if am:
            alias[am.group(1)] = am.group(2)
    bad, n = [], 0
    cache = {}

    def lines_of(name):
        if name not in cache:
            hits = [q for q in chapter_files(d) + sorted(
                os.path.join(d, f) for f in os.listdir(d) if f.endswith((".md", ".json")))
                if os.path.basename(q) == name]
            for role_path in resolve_inputs(d)["paths"].values():
                if os.path.basename(role_path) == name:
                    hits.append(role_path)
            cache[name] = read(hits[0]).splitlines() if hits else None
        return cache[name]

    for am in ALIAS_REF_RX.finditer(text):
        n += 1
        name, ln = alias.get(am.group(1)), int(am.group(2))
        if not name:
            bad.append("S%s 无别名定义" % am.group(1))
            continue
        ls = lines_of(name)
        if ls is None:
            bad.append("引用了找不到的文件：%s" % name)
        elif ln < 1 or ln > len(ls) or not ls[ln - 1].strip():
            bad.append("%s L%d 不存在或为空行" % (name, ln))
    miss = len(re.findall(r"\[未解析，回源：", text))
    if a.json:
        print(json.dumps({"refs": n, "bad": bad, "unresolved_items": miss}, ensure_ascii=False, indent=1))
    else:
        print("[口径卡校验] 引用 %d 条，断链 %d 条，未解析项 %d 条" % (n, len(bad), miss))
        for b in bad:
            print("  [断链] " + b)
        print("结论：%s" % ("通过" if not bad else "有断链（卡里的条款/行号不可信，重生成）"))
    return 0 if not bad else 1


def selftest():
    import shutil, subprocess, tempfile
    root = tempfile.mkdtemp(prefix="card_selftest_")
    try:
        d = os.path.join(root, "line")
        os.makedirs(d)
        und = os.path.join(root, "需求理解说明_v3.md")
        std = os.path.join(root, "税务_用例编写标准_v1.md")
        cl = os.path.join(root, "待产品确认清单.md")
        io.open(und, "w", encoding="utf-8").write(
            "# 理解\n\n## 四、判定矩阵\n\n### 4.5 到期提醒\n\n提醒规则正文一段。\n\n"
            "| Q14（清单 v18） | 标题 | **A（拍板）**：仅流程引擎展示侧 | 已答 |\n")
        io.open(std, "w", encoding="utf-8").write(
            "# 标准\n\n## 十、到期提醒域规则\n\n### 10.2 触发窗口（Q1-A）\n\n触发日集合与到期后持续。\n\n### 10.3 频次\n\n每日一次。\n")
        io.open(cl, "w", encoding="utf-8").write("# 清单\n\n- Q14 已答（拍板 A）\n")
        io.open(os.path.join(d, "_BRIEF.md"), "w", encoding="utf-8").write(
            "# BRIEF\n\n> 理解说明：`%s`\n> 域标准：`%s`\n> 清单：`%s`\n\n本章引用 §10.2。\n" % (und, std, cl))
        io.open(os.path.join(d, "_治理.json"), "w", encoding="utf-8").write(json.dumps(
            {"risks": [{"risk_id": "R-12.24-03", "description": "标题未按租户展示", "level": "P0"}],
             "tc_risk_map": {"TC-TITLE-01": ["R-12.24-03"]}}, ensure_ascii=False))
        io.open(os.path.join(d, "_coverage_seed.json"), "w", encoding="utf-8").write("{}")
        io.open(os.path.join(d, "05_TITLE_标题.md"), "w", encoding="utf-8").write(
            "## 五、标题\n\n#### TC-TITLE-01 标题展示（P0）\n| 判断依据 | risk_id：R-12.24-03（Q14-A；§10.2） |\n")
        refs = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "references", "assertion_rules.tax.json")
        if os.path.isfile(refs):
            shutil.copy(refs, os.path.join(d, "assertion_rules.tax.json"))

        def run(*args):
            return subprocess.run([sys.executable, "-X", "utf8", __file__] + list(args),
                                  capture_output=True, text=True, encoding="utf-8", errors="replace")

        ok = True
        p = run("--dir", d, "--chapter", "05")
        card = os.path.join(d, "_口径卡_05.md")
        text = read(card) if os.path.isfile(card) else ""
        size = len(text.encode("utf-8"))
        good = (p.returncode == 0 and os.path.isfile(card) and size <= CARD_LIMIT + 400
                and "§10.2" in text and "R-12.24-03" in text and "Q14" in text)
        ok &= good
        print("[1] 生成口径卡 %d 字节，含 Q/风险/§ → rc=%d %s" % (size, p.returncode, "OK" if good else "FAIL"))

        p = run("--check", "--dir", d, "--chapter", "05")
        ok &= (p.returncode == 0)
        print("[2] --check 全链通 → rc=%d %s" % (p.returncode, "OK" if p.returncode == 0 else "FAIL"))

        io.open(std, "w", encoding="utf-8").write("# 标准\n\n## 十、短\n")   # 行数变少 → 旧行号断链
        io.open(card, "a", encoding="utf-8").write("\n- 假条款（S3 L999）\n")
        p = run("--check", "--dir", d, "--chapter", "05")
        ok &= (p.returncode == 1)
        print("[3] 引用行不存在 → rc=%d 判定断链 %s" % (p.returncode, "OK" if p.returncode == 1 else "FAIL"))

        p = run("--dir", d, "--chapter", "99")
        ok &= (p.returncode == 2)
        print("[4] 章不存在 → rc=%d（2=输入缺失） %s" % (p.returncode, "OK" if p.returncode == 2 else "FAIL"))

        p = run("--check", "--dir", os.path.join(root, "nope"), "--chapter", "05")
        ok &= (p.returncode == 2)
        print("[5] 目录不存在 → rc=%d %s" % (p.returncode, "OK" if p.returncode == 2 else "FAIL"))

        print("[SELFTEST]", "OK" if ok else "FAIL")
        return 0 if ok else 1
    finally:
        shutil.rmtree(root, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser(description="分章口径卡（本章 Q 拍板/风险/§条款/断言规则，≤5KB，带行号溯源）")
    ap.add_argument("--dir", help="线目录")
    ap.add_argument("--chapter", help="章号或前缀，如 05 / FIELD")
    ap.add_argument("--check", action="store_true", help="校验已生成口径卡的每条引用行真实存在")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not (a.dir and a.chapter):
        ap.error("--dir/--chapter 必填（或用 --selftest）")
    return do_check(a) if a.check else do_gen(a)


if __name__ == "__main__":
    sys.exit(main())
