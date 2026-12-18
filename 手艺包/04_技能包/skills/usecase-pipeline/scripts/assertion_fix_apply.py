# -*- coding: utf-8 -*-
"""assertion_fix_apply.py — 质疑修复包机械项自动改写器（v1 2026-12-17）

目的：修复耗时 12~70 秒/项（空仓轮1 50 项 10:13、销项三轮修复 25:43、税务 1 项 5:03），
其中大量是"无出处日志字面量/金额格式/risk_id 未对齐"这类可机械替换项。本脚本只做三类
确定性改写，其余一律列"留给代理"，不猜语义、不改用例结论。

输入：`_fix_roundN.jsonl`（fix_pack 同构条目：id/severity/file/tc/snippet/fix/source）。
v1 三类改写器：
  ① 缺省日志字面量/行号/菜单文档引用 → 把该 TC 的「测试方法」行替换为标准句
     （照销项 F08/F09 改法：按发起时刻前后 10 分钟取整行原文，关键字转测首日现场核实，
     有改造前基线时逐字段比对、无基线记 BLOCKED；测试方法行内的片段才自动改）。
  ② 金额与数值格式规范化：去千分位；按 fix 里"N位小数/0.9→0.90/保留N位"统一小数位（缺省 2 位）。
  ③ risk_id 对齐 `_治理.json` 的 `tc_risk_map`（块内已有 risk_id：旧值时才改）。

每条改写：先备份分章（<file>.bak_assertfix_<时间戳>_<id>）→ 应用 → 对受影响章跑
`assemble.py`（现组装一份预览册到临时目录：结构门禁＋读册契约）、`fix_regress.py`（扫同一份
预览册）、`md_casebook_lint.py --part --strict` → 任一红则回滚该条并还原原文。
输出 `_fix_roundN_apply.md`（已改/已回滚/留给代理）。

用法：
  python -X utf8 assertion_fix_apply.py --pack "_fix_round1.jsonl" --chapter-dir "<分章目录>" \
      [--governance "_治理.json"] [--out "_fix_round1_apply.md"] \
      [--letters Q] [--pre _PRE.md] [--brief _BRIEF.md] [--book "<成册.md>"] [--dry-run]
  python -X utf8 assertion_fix_apply.py --selftest

退出码：0=无回滚（含全部留给代理）；1=有条目改写后检查红被回滚；2=输入/参数错误。
"""
import argparse
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
SKILLS_ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
LINT = os.path.join(SKILLS_ROOT, "usecase-generator", "scripts", "md_casebook_lint.py")
ASSEMBLE = os.path.join(HERE, "assemble.py")
FIXREG = os.path.join(HERE, "fix_regress.py")

sys.path.insert(0, HERE)
try:
    import fix_pack
except Exception:  # pragma: no cover
    fix_pack = None

TC_RX = re.compile(r"(?m)^####\s+(?:~~)?(TC-[A-Za-z0-9\-]+)(?:~~)?\b.*$")
TM_RX = re.compile(r"(?m)^\|\s*测试方法\s*\|\s*(.*?)\s*\|\s*$")
LOG_HINT = re.compile(r"无出处|日志字面量|完整日志字面量|日志关键字|行号|菜单逻辑文档|菜单文档|LqService|不臆造字面量")
STD_TEST_METHOD = ("ZBASE 应用 phecda-invoice-service，按各操作发起时刻前后 10 分钟取整行原文；"
                   "精确检索关键字以转测首日现场核实为准（记录实际关键字，不臆造字面量）；"
                   "有改造前基线（PRE-16 测试留档）时逐字段比对字段集合与取值，无基线时记 BLOCKED（不计通过率）")


def read(p):
    return io.open(p, encoding="utf-8-sig", errors="replace").read()


def write(p, text):
    io.open(p, "w", encoding="utf-8", newline="\n").write(text)


def norm(s):
    return re.sub(r"\s+", "", s or "")


def tc_span(text, tc):
    """→ (start, end)；TC 块从标题到下一个 #### 标题前。"""
    ms = list(TC_RX.finditer(text))
    for i, m in enumerate(ms):
        if m.group(1).upper() == tc.upper():
            return m.start(), (ms[i + 1].start() if i + 1 < len(ms) else len(text))
    return None


def extract_target_method(fix):
    m = re.search(r"测试方法(?:改为|改成|替换为|：|:)?\s*[『「\"]([^』」\"]+)[』」\"]", fix or "")
    if not m:
        return STD_TEST_METHOD
    return re.sub(r"\s+", " ", m.group(1)).strip()


def apply_log_literal(block, item):
    m = TM_RX.search(block)
    if not m:
        return None, "块内无测试方法行"
    row = m.group(1).strip()
    snip = (item.get("snippet") or "").strip()
    if not snip or norm(snip) not in norm(row):
        return None, "片段不在测试方法行（需语义改写，留代理）"
    target = extract_target_method(item.get("fix") or "")
    if target == row:
        return None, "测试方法已是标准句"
    return block[:m.start(1)] + target + block[m.end(1):], None


def apply_amount(block, item):
    fix = item.get("fix") or ""
    new = block
    if "千分位" in fix:
        while True:
            nxt = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", new)
            if nxt == new:
                break
            new = nxt
    target = None
    for rx in (r"(\d+)\s*位小数", r"小数\s*(\d+)\s*位", r"保留\s*(\d+)\s*位"):
        m = re.search(rx, fix)
        if m:
            target = int(m.group(1))
            break
    if target is None:
        m = re.search(r"→\s*\d+\.(\d+)", fix)
        if m:
            target = len(m.group(1))
        elif "小数" in fix:
            target = 2
    if target:
        def pad(mm):
            d = mm.group(2)
            return mm.group(1) + "." + (d + "0" * (target - len(d)) if len(d) < target else d)
        new = re.sub(r"(?<![A-Za-z0-9.§])(\d+)\.(\d{1,%d})(?!\d)" % target, pad, new)
    if new == block:
        return None, "无可机械改写的数值"
    return new, None


def apply_risk(block, item, gov):
    tc = (item.get("tc") or "").strip().upper()
    tc_map = (gov or {}).get("tc_risk_map") or {}
    target = tc_map.get(tc) or tc_map.get(tc.upper()) or []
    if isinstance(target, str):
        target = [target]
    if not target:
        return None, "治理 tc_risk_map 无该 TC"
    m = re.search(r"(risk_id\s*[：:]\s*)([^）)\n;；]+)", block)
    if not m:
        return None, "TC 块内无 risk_id 字段（非机械可加）"
    newval = "、".join(str(x) for x in target)
    if m.group(2).strip() == newval:
        return None, "risk_id 已对齐"
    return block[:m.start(2)] + newval + block[m.end(2):], None


def run_cmd(cmd, cwd=None):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8",
                       errors="replace", env={**os.environ, "PYTHONUTF8": "1"})
    tail = ((p.stdout or "") + (p.stderr or "")).strip().splitlines()
    return p.returncode, (tail[-1] if tail else "")


def build_preview(chapter_dir, letters, gov, title):
    """fix_regress 只扫成册文本，必须用当前分章现组装一份预览册，否则查的是旧册。"""
    out = os.path.join(tempfile.mkdtemp(prefix="assertfix_pv_"), "preview.md")
    cmd = [sys.executable, ASSEMBLE, "--dir", ".", "--out", out, "--title", title,
           "--letters", letters]
    if gov and os.path.isfile(gov):
        cmd += ["--governance-manifest", gov]
    rc, tail = run_cmd(cmd, cwd=chapter_dir)
    return (out if rc == 0 and os.path.isfile(out) else None), rc, tail


def run_checks(chapter, title, chapter_dir, gov, letters, pre, brief):
    fails = []
    preview, rc, tail = build_preview(chapter_dir, letters, gov, title)
    if preview:
        fixreg = [sys.executable, FIXREG, "--book", preview, "--chapter-dir", chapter_dir]
        for flag, path in (("--pre", pre), ("--brief", brief)):
            if path and os.path.isfile(path):
                fixreg += [flag, path]
        rc, tail = run_cmd(fixreg)
        if rc != 0:
            fails.append("fix_regress rc=%d %s" % (rc, tail[:120]))
    else:
        fails.append("assemble 预览 rc=%d %s" % (rc, tail[:120]))
    rc, tail = run_cmd([sys.executable, LINT, chapter, "--part", "--strict"])
    if rc != 0:
        fails.append("lint rc=%d %s" % (rc, tail[:120]))
    return fails


def find_default(chapter_dir, name):
    p = os.path.join(chapter_dir, name)
    return p if os.path.isfile(p) else None


def describe(item):
    return "%s｜%s" % (item.get("file") or "—", item.get("tc") or "—")


def run(pack, chapter_dir="", book="", governance="", out="", letters="Q", pre="", brief="",
        dry_run=False):
    chapter_dir = os.path.abspath(chapter_dir) if chapter_dir else ""
    if not os.path.isdir(chapter_dir):
        print("[ERROR] --chapter-dir 不存在：%s" % chapter_dir, file=sys.stderr)
        return 2
    items = fix_pack.load_items(pack) if fix_pack else []
    if not items:
        print("[ERROR] 修复清单为空或无法解析：%s" % pack, file=sys.stderr)
        return 2
    gov_path = governance or find_default(chapter_dir, "_治理.json")
    gov = {}
    if gov_path and os.path.isfile(gov_path):
        try:
            gov = json.load(io.open(gov_path, encoding="utf-8-sig"))
        except Exception as e:
            print("[WARN] 治理 JSON 读取失败：%s" % e, file=sys.stderr)
    pre = pre or find_default(chapter_dir, "_PRE.md")
    brief = brief or find_default(chapter_dir, "_BRIEF.md")
    title = os.path.splitext(os.path.basename(book))[0] if book else os.path.basename(chapter_dir)

    cache = {}
    applied, rolled, left = [], [], []
    ts = time.strftime("%Y%m%d_%H%M%S")
    for it in items:
        rid = (it.get("id") or "").strip() or "?"
        file_ = (it.get("file") or "").strip()
        tc = (it.get("tc") or "").strip()
        if fix_pack:
            path = fix_pack.resolve_file(file_, chapter_dir)
        else:
            cand = os.path.join(chapter_dir, file_)
            path = cand if os.path.isfile(cand) else None
        if not path:
            left.append((rid, it, "文件不存在：%s" % file_))
            continue
        path = os.path.abspath(str(path))
        text = cache.get(path) or read(path)
        span = tc_span(text, tc)
        if not span:
            left.append((rid, it, "TC 不在该文件：%s" % tc))
            continue
        s, e = span
        block = text[s:e]
        kind, reason = None, None
        if LOG_HINT.search((it.get("fix") or "") + " " + (it.get("snippet") or "")):
            new_block, reason = apply_log_literal(block, it)
            kind = "日志字面量"
        else:
            new_block, reason = None, None
        if new_block is None and reason is None and re.search(r"千分位|小数位|小数|补零|数值格式|金额格式", it.get("fix") or ""):
            new_block, reason = apply_amount(block, it)
            kind = "金额格式"
        if new_block is None and reason is None and re.search(r"risk_id|tc_risk_map|治理\.json", (it.get("fix") or "") + " " + (it.get("snippet") or ""), re.I):
            new_block, reason = apply_risk(block, it, gov)
            kind = "risk_id"
        if new_block is None:
            left.append((rid, it, reason or "非机械类，留代理"))
            continue
        if dry_run:
            applied.append((rid, it, kind, "dry-run"))
            cache[path] = text[:s] + new_block + text[e:]
            continue
        bak = "%s.bak_assertfix_%s_%s" % (path, ts, rid)
        shutil.copy2(path, bak)
        new_text = text[:s] + new_block + text[e:]
        write(path, new_text)
        fails = run_checks(path, title, chapter_dir, gov_path, letters, pre, brief)
        if fails:
            write(path, text)
            rolled.append((rid, it, kind, "；".join(fails)))
        else:
            cache[path] = new_text
            applied.append((rid, it, kind, "检查三绿"))

    if dry_run:
        print("[dry-run] 可机械改写 %d 条：%s；留给代理 %d 条"
              % (len(applied), "、".join(r[0] for r in applied), len(left)))
        for rid, it, kind, why in applied:
            print("  - %s %s [%s]" % (rid, describe(it), kind))
        return 0

    out = out or os.path.join(chapter_dir, "_fix_apply.md")
    L = ["# 质疑修复自动应用报告", "",
         "> 生成：assertion_fix_apply.py（v1）｜输入：`%s`｜分章源：`%s`" % (pack, chapter_dir),
         "> 已改 %d ｜ 已回滚 %d ｜ 留给代理 %d" % (len(applied), len(rolled), len(left)),
         "", "## 已改（%d）" % len(applied), "",
         "| ID | 严重度 | 文件 | TC | 类 | 结果 |", "| --- | --- | --- | --- | --- | --- |"]
    for rid, it, kind, why in applied:
        L.append("| %s | %s | %s | %s | %s | %s |" % (rid, it.get("severity", ""), it.get("file", ""),
                                                       it.get("tc", ""), kind, why))
    L += ["", "## 已回滚（%d）" % len(rolled), "",
          "| ID | 严重度 | 文件 | TC | 类 | 回滚原因 |", "| --- | --- | --- | --- | --- | --- |"]
    for rid, it, kind, why in rolled:
        L.append("| %s | %s | %s | %s | %s | %s |" % (rid, it.get("severity", ""), it.get("file", ""),
                                                       it.get("tc", ""), kind, why.replace("|", "／")))
    L += ["", "## 留给代理（%d）" % len(left), "",
          "| ID | 严重度 | 文件 | TC | 原因 |", "| --- | --- | --- | --- | --- |"]
    for rid, it, why in left:
        L.append("| %s | %s | %s | %s | %s |" % (rid, it.get("severity", ""), it.get("file", ""),
                                                 it.get("tc", ""), why.replace("|", "／")))
    write(out, "\n".join(L) + "\n")
    print("已改 %d / 已回滚 %d / 留给代理 %d → %s" % (len(applied), len(rolled), len(left), out))
    return 1 if rolled else 0


# ────────────────────────── selftest ──────────────────────────

def selftest():
    tmp = tempfile.mkdtemp(prefix="assertfix_")
    ch = os.path.join(tmp, "ch")
    os.makedirs(ch)
    chap = """## 一、示例章（3 条）

### 1.1 基础（3 条）

#### TC-X-01 示例一（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 已登录系统 |
| 操作步骤 | 1. 执行动作 |
| 预期结果 | 页面返回结果 |
| 判断依据 | 需求要求返回结果（源：理解说明 §1.1） |
| 测试方法 | 日志关键字「【财务中台】红冲,查询数电红字确认单明细信息,req=:」 |

#### TC-X-02 示例二（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 已登录系统 |
| 操作步骤 | 1. 查看金额 |
| 预期结果 | 金额显示 1,234.5 元 |
| 判断依据 | 金额按政策计算（源：理解说明 §1.2） |
| 测试方法 | 场景法 |

#### TC-X-03 示例三（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 已登录系统 |
| 操作步骤 | 1. 执行动作 |
| 预期结果 | 页面返回结果 |
| 判断依据 | 需求要求返回结果（源：理解说明 §1.3；risk_id：R-OLD） |
| 测试方法 | 场景法 |
"""
    write(os.path.join(ch, "01_X.md"), chap)
    risks = [dict(risk_id="R-%02d" % i, description="x", level="low", risk_owner="开发",
                  impact=1, likelihood=1, exposure=1, minimum_priority="P1", test_depth="功能级",
                  nfr_dimensions=["functional"], execution_set=["full"], residual_risk="None",
                  risk_acceptor="None", tc_ids=[tc])
             for i, tc in ((1, "TC-X-01"), (2, "TC-X-02"), (3, "TC-X-03"), (4, "TC-X-03"))]
    gov = {"schema_version": "1.0",
           "requirement": {"id": "REQ-X", "name": "示例", "version": "1", "intake_tier": "standard"},
           "phase": "design", "policy": {}, "full_spectrum": {}, "risks": risks,
           "execution_sets": {"full": {"tc_ids": ["TC-X-01", "TC-X-02", "TC-X-03"]}},
           "readiness": {"status": "ready", "note": ""},
           "tc_risk_map": {"TC-X-01": ["R-01"], "TC-X-02": ["R-02"], "TC-X-03": ["R-03", "R-04"]},
           "execution_plan": {"selected_set": "full",
                              "planned_tc_ids": ["TC-X-01", "TC-X-02", "TC-X-03"]}}
    govp = os.path.join(tmp, "_治理.json")
    write(govp, json.dumps(gov, ensure_ascii=False, indent=1))
    book = os.path.join(tmp, "book.md")
    rc, tail = run_cmd([sys.executable, ASSEMBLE, "--dir", ch, "--out", book, "--title", "测试用例",
                        "--letters", "Q", "--governance-manifest", govp])
    if rc != 0 or not os.path.isfile(book):
        print("[SELFTEST] 夹具组装失败：%s" % tail)
        return 1
    pack = os.path.join(tmp, "_fix_round1.jsonl")
    items = [
        {"id": "F1", "severity": "硬性", "file": "01_X.md", "tc": "TC-X-01",
         "snippet": "日志关键字「【财务中台】红冲,查询数电红字确认单明细信息,req=:」",
         "fix": "删除无出处日志字面量：测试方法改为『ZBASE 应用 phecda-invoice-service，按发起时刻前后 10 分钟取整行原文；关键字以转测首日现场核实为准（不臆造字面量）』"},
        {"id": "F2", "severity": "硬性", "file": "01_X.md", "tc": "TC-X-02",
         "snippet": "金额显示 1,234.5 元", "fix": "去千分位并统一两位小数"},
        {"id": "F3", "severity": "建议", "file": "01_X.md", "tc": "TC-X-03",
         "snippet": "risk_id：R-OLD", "fix": "risk_id 对齐 _治理.json 的 tc_risk_map"},
        {"id": "F4", "severity": "建议", "file": "01_X.md", "tc": "TC-X-01",
         "snippet": "页面返回结果", "fix": "补语义断言（需人工）"},
    ]
    io.open(pack, "w", encoding="utf-8", newline="\n").write(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in items) + "\n")
    out = os.path.join(tmp, "_fix_round1_apply.md")
    rc = run(pack, chapter_dir=ch, book=book, governance=govp, out=out, letters="Q")
    text = read(os.path.join(ch, "01_X.md"))
    report = read(out)
    ok1 = (rc == 0 and "1234.50" in text and "risk_id：R-03、R-04" in text
           and "日志关键字「【财务中台】" not in text
           and "## 留给代理（1）" in report and "| F4 |" in report
           and "## 已改（3）" in report)
    # 回滚：标准句含 Q24 污染，fix_regress 必红 → 该条回滚
    pack2 = os.path.join(tmp, "_fix_round2.jsonl")
    items2 = [{"id": "F5", "severity": "建议", "file": "01_X.md", "tc": "TC-X-02",
               "snippet": "场景法", "fix": "无出处日志字面量：测试方法改为『Q24 违规句』"}]
    io.open(pack2, "w", encoding="utf-8", newline="\n").write(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in items2) + "\n")
    out2 = os.path.join(tmp, "_fix_round2_apply.md")
    rc2 = run(pack2, chapter_dir=ch, book=book, governance=govp, out=out2, letters="Q")
    text2 = read(os.path.join(ch, "01_X.md"))
    report2 = read(out2)
    ok2 = rc2 == 1 and "| 测试方法 | 场景法 |" in text2 and "## 已回滚（1）" in report2
    # dry-run 不落盘
    out3 = os.path.join(tmp, "_fix_round3_apply.md")
    rc3 = run(pack2, chapter_dir=ch, book=book, governance=govp, out=out3, letters="Q", dry_run=True)
    ok3 = rc3 == 0 and not os.path.exists(out3)
    cases = [("三类机械改写+留给代理", ok1), ("检查红回滚", ok2), ("dry-run 不落盘", ok3)]
    bad = 0
    for name, ok in cases:
        print(("PASS " if ok else "FAIL ") + name)
        bad += 0 if ok else 1
    print("---- %d/%d 通过 ----" % (len(cases) - bad, len(cases)))
    return 0 if bad == 0 else 1


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--pack")
    ap.add_argument("--chapter-dir", default="")
    ap.add_argument("--book", default="")
    ap.add_argument("--governance", default="")
    ap.add_argument("--out", default="")
    ap.add_argument("--letters", default="Q")
    ap.add_argument("--pre", default="")
    ap.add_argument("--brief", default="")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.pack:
        ap.error("需 --pack（或 --selftest）")
    return run(a.pack, chapter_dir=a.chapter_dir, book=a.book, governance=a.governance,
               out=a.out, letters=a.letters, pre=a.pre, brief=a.brief, dry_run=a.dry_run)


if __name__ == "__main__":
    sys.exit(main())
