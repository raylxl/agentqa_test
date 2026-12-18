# -*- coding: utf-8 -*-
"""fix_pack.py — 质疑修复包锚定校验与派发器（v1 2026-12-15）

解决：质疑方合成的修复清单常有无锚点/锚点错位项，修复代理 15.5min/94 次调用/约 6M tokens
全花在定位上（2026-12-14 实测）。本脚本把"文件＋TC＋原文片段＋改法"转成**可机器校验**的
修复包：逐条验证锚点真实存在（文件在、TC 在该文件、片段在该 TC 块内），按文件分组、按严重度
排序，并给出并行派发建议（>30 项或跨 ≥4 文件 → 2~3 个修复代理）。

输入（三选一）：
  --pack <items.jsonl|items.json>   JSONL 每行一条，或 JSON 数组；字段见下
  --md <清单.md>                     Markdown 表格（表头含 文件/TC/原文片段 等列）
  --selftest                        运行自检（合成用例，不写盘）

条目字段（JSONL/JSON）：
  id        编号（可选；缺省按 F1、F2…编号）
  severity  硬性|告警|建议|缺口（也接受 红|黄|硬；缺省=硬性）
  file      分章源文件名（相对 --chapter-dir，或绝对路径）
  tc        TC 编号（如 TC-CZ2-01）
  snippet   原文片段（须能在该 TC 块内定位；可跨单元格，校验时归一化空白与竖线）
  fix       改法要点（可选但建议；缺失记提示不记红）
  source    来源（可选：门禁A/门禁B·轮1 等）
  disposition 告警当轮定性（可选，也接受 定性/处置）：三选一——升硬性（或写 升硬性/转硬性）／
            批准（写进 _approved.json，含「批准」字样并在说明写理由）／下轮焦点（下轮必查焦点）。
            告警条目未填或填了无法识别的定性 → 计入「未定性告警」。

告警当轮定性（2026-12-17 增）：每条告警当轮三选一（升硬性当轮修／写进 _approved.json 并写理由／
列为下轮必查焦点），禁止"留作告警"进下一轮；_fix_roundN.md 头部写「未定性告警 N 条」，N>0 打印
`[黄]`；--strict-warnings 时 N>0 退出 2。

校验规则（红=阻断派发）：
  ① 三要素齐全：file + tc + snippet 任一缺失 → 红
  ② 文件存在（按 --chapter-dir/文件名/绝对路径解析）→ 否则红
  ③ TC 在该文件中存在 → 否则红
  ④ snippet 归一化后能在该 TC 块内找到 → 否则红（片段不在该 TC 内=锚点错位）
  ⑤ 同 (file, tc, 归一化片段) 重复 → 黄（去重提示）

用法：
  python fix_pack.py --pack items.jsonl --chapter-dir <分章目录> [--out 修复包.md] [--json] [--strict-warnings]
  python fix_pack.py --md 清单.md --chapter-dir <分章目录> --out 修复包.md
  python fix_pack.py --selftest

退出码：0=锚点全通过（可派发）；1=存在红项（先补锚点）；2=输入/参数错误，或 --strict-warnings 且有未定性告警。
"""
import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

TC_HEAD_RX = re.compile(r"^####\s+(TC-[A-Za-z0-9\-]+)\b.*$", re.M)
NEXT_HEAD_RX = re.compile(r"^(?:#{1,4})\s+", re.M)

SEV_MAP = {"硬性": "硬性", "红": "硬性", "硬": "硬性",
           "告警": "告警", "警告": "告警", "提醒": "告警",
           "建议": "建议", "黄": "建议",
           "缺口": "缺口", "缺": "缺口", "观察": "建议"}
SEV_ORDER = {"硬性": 0, "缺口": 1, "告警": 2, "建议": 3}
DISPOSITION_RX = re.compile(r"升硬性|转硬性|按硬性|硬性|批准|approved|下轮|焦点|必查", re.I)


def norm(s: str) -> str:
    """归一化：<br> 视作行分隔，去空白/表格竖线/步骤编号（片段可跨单元格；金额不受影响）"""
    s = re.sub(r"<br\s*/?>", "\x00", s or "", flags=re.I)
    s = re.sub(r"[\s|]+", "", s)
    s = re.sub(r"\x00\d+[.、]?", "\x00", s)   # 步骤编号（仅行首形式）
    return s.replace("\x00", "")


def read(p: str) -> str:
    return Path(p).read_text(encoding="utf-8-sig", errors="replace")


def load_items(path: str):
    """JSONL / JSON 数组 → 条目列表"""
    text = read(path)
    stripped = text.lstrip()
    if stripped.startswith("["):
        data = json.loads(text)
        if not isinstance(data, list):
            raise SystemExit("[ERROR] JSON 顶层不是数组：%s" % path)
        return data
    items = []
    for ln in text.splitlines():
        s = ln.strip()
        if not s or s.startswith("#"):
            continue
        items.append(json.loads(s))
    return items


def parse_md_table(path: str):
    """Markdown 表格 → 条目列表（按表头名字映射列）"""
    lines = read(path).splitlines()
    header = None
    items = []
    aliases = {
        "id": ("编号", "ID", "id"),
        "severity": ("严重度", "级别", "严重", "severity"),
        "file": ("文件", "分章", "文件（分章源）", "file"),
        "tc": ("TC", "TC编号", "用例", "tc"),
        "snippet": ("原文片段", "锚点", "片段", "原文", "snippet"),
        "fix": ("改法", "改法要点", "建议", "fix"),
        "source": ("来源", "轮次", "source"),
        "disposition": ("定性", "处置", "disposition"),
    }
    for ln in lines:
        s = ln.strip()
        if not s.startswith("|"):
            header = None if header is None else header
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if header is None:
            if any(a in (c or "") for c in cells for a in aliases["file"] + aliases["tc"]):
                header = []
                for c in cells:
                    key = None
                    for k, names in aliases.items():
                        if c in names or any(n in c for n in names):
                            key = k
                            break
                    header.append(key)
            continue
        if all(re.fullmatch(r":?-{2,}:?", c or "") for c in cells):
            continue
        if len(cells) < len([h for h in header if h]):
            continue
        row = {}
        for k, v in zip(header, cells):
            if k:
                row[k] = v
        if row.get("file") or row.get("tc") or row.get("snippet"):
            items.append(row)
    if not items:
        raise SystemExit("[ERROR] 未从 Markdown 解析到表格条目：%s" % path)
    return items


def tc_blocks(text: str):
    """→ {tc_id: 块文本}（TC 块 = 本 TC 标题到下一个标题之间）"""
    out = {}
    ms = list(TC_HEAD_RX.finditer(text))
    for i, m in enumerate(ms):
        start = m.start()
        end = len(text)
        for nm in NEXT_HEAD_RX.finditer(text, m.end()):
            end = nm.start()
            break
        out.setdefault(m.group(1), text[start:end])
    return out


def resolve_file(name: str, chapter_dir: str):
    """定位分章源文件：绝对路径 → chapter_dir 直连 → basename 匹配"""
    if not name:
        return None
    p = Path(name)
    if p.is_absolute() and p.is_file():
        return p
    if chapter_dir:
        cand = Path(chapter_dir) / name
        if cand.is_file():
            return cand
        base = p.name
        for f in Path(chapter_dir).glob("*.md"):
            if f.name == base:
                return f
    return None


def check_items(items, chapter_dir):
    """→ (rows, reds, yellows)；rows=带校验结果的条目"""
    rows, reds, yellows = [], [], []
    seen = {}
    for i, it in enumerate(items, 1):
        rid = (it.get("id") or "F%d" % i).strip()
        sev_raw = (it.get("severity") or "硬性").strip()
        sev = SEV_MAP.get(sev_raw)
        file_ = (it.get("file") or "").strip()
        tc = (it.get("tc") or "").strip().upper()
        snippet = (it.get("snippet") or it.get("anchor") or "").strip()
        fix = (it.get("fix") or "").strip()
        source = (it.get("source") or "").strip()
        disp = (it.get("disposition") or it.get("定性") or it.get("处置") or "").strip()
        row = {"id": rid, "severity": sev or sev_raw, "file": file_, "tc": tc,
               "snippet": snippet, "fix": fix, "source": source, "disposition": disp,
               "errors": [], "warns": []}
        # 告警当轮三选一；未定性告警计入统计，不得默认溜进下一轮
        row["triaged"] = (row["severity"] != "告警") or bool(disp and DISPOSITION_RX.search(disp))

        if not sev:
            row["errors"].append("严重度无法识别=%r（应为 硬性/告警/建议/缺口）" % sev_raw)
        missing = [k for k, v in (("file", file_), ("tc", tc), ("snippet", snippet)) if not v]
        if missing:
            row["errors"].append("锚点三要素缺失：%s" % "、".join(missing))
        if not fix:
            row["warns"].append("缺改法要点（建议补；不补不阻断）")

        path = resolve_file(file_, chapter_dir) if file_ else None
        if file_ and path is None:
            row["errors"].append("文件不存在（chapter-dir 下未找到）：%s" % file_)
        if path and tc and snippet:
            text = read(str(path))
            blocks = tc_blocks(text)
            if tc not in blocks:
                row["errors"].append("TC 不在该文件中：%s" % tc)
            else:
                block = blocks[tc]
                if norm(snippet) not in norm(block):
                    row["errors"].append("片段不在该 TC 块内（锚点错位，先对原文再派发）：%s" % snippet[:40])
        key = (file_, tc, norm(snippet))
        if key in seen and any(key):
            row["warns"].append("与 %s 重复（去重提示）" % seen[key])
            yellows.append("%s ↔ %s 重复" % (rid, seen[key]))
        else:
            seen[key] = rid
        if row["errors"]:
            reds.append("%s：%s" % (rid, "；".join(row["errors"])))
        rows.append(row)
    return rows, reds, yellows


def grouping(rows):
    """按文件均衡分组；>30 项或跨 ≥4 文件 → 2~3 个修复代理"""
    files = {}
    for r in rows:
        files.setdefault(r["file"] or "(未填文件)", []).append(r)
    n_files = len(files)
    need_parallel = len(rows) > 30 or n_files >= 4
    if not need_parallel:
        return 1, [sorted(files.items(), key=lambda kv: -len(kv[1]))]
    n_agents = 2 if n_files <= 5 else 3
    buckets = [{"files": [], "count": 0} for _ in range(n_agents)]
    for fname, items in sorted(files.items(), key=lambda kv: -len(kv[1])):
        b = min(buckets, key=lambda x: x["count"])
        b["files"].append((fname, items))
        b["count"] += len(items)
    return n_agents, [[(fname, items) for fname, items in b["files"]] for b in buckets]


def render_pack(rows, reds, yellows, chapter_dir):
    from collections import Counter
    cnt = Counter(r["severity"] for r in rows)
    per_file = Counter(r["file"] or "(未填文件)" for r in rows)
    undetermined = [r for r in rows if r["severity"] == "告警" and not r["triaged"]]
    n_agents, groups = grouping(rows)
    L = []
    L.append("# 质疑修复包（锚定校验版 v1）")
    L.append("")
    L.append("> 生成：fix_pack.py（2026-12-15）｜分章源：`%s`" % (chapter_dir or "—"))
    L.append("> 总项 %d ｜ 硬性 %d ｜ 缺口 %d ｜ 告警 %d ｜ 建议 %d ｜ 锚点红 %d ｜ 黄 %d ｜ 未定性告警 %d 条"
             % (len(rows), cnt.get("硬性", 0), cnt.get("缺口", 0), cnt.get("告警", 0),
                cnt.get("建议", 0), len(reds), len(yellows), len(undetermined)))
    L.append("")
    if undetermined:
        L.append("## ⚠ 未定性告警（当轮三选一：升硬性当轮修／写进 _approved.json＋理由／列为下轮必查焦点；"
                 "禁止留作告警进下一轮）")
        for r in undetermined:
            L.append("- **%s**［告警］%s：%s（补 disposition 后重跑）"
                     % (r["id"], r["file"] or "—", (r["snippet"] or r["tc"])[:70]))
        L.append("")
    if reds:
        L.append("## ⛔ 锚点红项（先补锚点，禁派发）")
        for x in reds:
            L.append("- " + x)
        L.append("")
    if yellows:
        L.append("## ⚠ 黄项")
        for x in yellows:
            L.append("- " + x)
        L.append("")
    L.append("## 派发建议")
    L.append("")
    if n_agents == 1:
        L.append("- 单修复代理（≤30 项且 <4 文件），按下方清单顺序修。")
    else:
        L.append("- 并行 **%d** 个修复代理（>30 项或跨 ≥4 文件），按文件分组如下；公共文件归一个代理统一管防写冲突。" % n_agents)
        for gi, g in enumerate(groups, 1):
            names = "、".join("`%s`(%d)" % (f, len(items)) for f, items in g)
            L.append("  - 代理 %d：%s" % (gi, names))
    L.append("")
    L.append("## 按文件清单（严重度排序）")
    for fname in sorted(per_file, key=lambda f: (-per_file[f], f)):
        items = sorted([r for r in rows if (r["file"] or "(未填文件)") == fname],
                       key=lambda r: (SEV_ORDER.get(r["severity"], 9), r["id"]))
        L.append("")
        L.append("### %s（%d 项）" % (fname, len(items)))
        for r in items:
            L.append("")
            L.append("- **%s**［%s］%s%s%s" % (r["id"], r["severity"],
                                              ("·" + r["source"]) if r["source"] else "",
                                              ("｜定性：" + r["disposition"]) if r.get("disposition") else "",
                                              ("｜" + "；".join(r["warns"])) if r["warns"] else ""))
            L.append("  - TC：%s" % (r["tc"] or "—"))
            L.append("  - 原文片段：`%s`" % (r["snippet"] or "—"))
            L.append("  - 改法要点：%s" % (r["fix"] or "（待补）"))
    return "\n".join(L) + "\n"


def run(pack=None, md=None, chapter_dir="", out=None, as_json=False, strict_warnings=False):
    if pack:
        items = load_items(pack)
    elif md:
        items = parse_md_table(md)
    else:
        raise SystemExit("[ERROR] 需 --pack 或 --md")
    if not items:
        raise SystemExit("[ERROR] 清单为空")
    rows, reds, yellows = check_items(items, chapter_dir)
    undetermined = [r for r in rows if r["severity"] == "告警" and not r["triaged"]]
    pack_md = render_pack(rows, reds, yellows, chapter_dir)
    if out:
        Path(out).parent.mkdir(parents=True, exist_ok=True)
        Path(out).write_text(pack_md, encoding="utf-8")
    if as_json:
        n_agents, groups = grouping(rows)
        print(json.dumps({"ok": not reds, "total": len(rows), "red": reds, "yellow": yellows,
                          "undetermined_warnings": len(undetermined),
                          "undetermined_ids": [r["id"] for r in undetermined],
                          "agents": n_agents,
                          "groups": [[{"file": f, "count": len(items)} for f, items in g] for g in groups]},
                         ensure_ascii=False, indent=1))
    else:
        print(pack_md)
    if undetermined:
        print("[黄] 未定性告警 %d 条：%s（当轮三选一：升硬性／写 _approved.json＋理由／列为下轮焦点）"
              % (len(undetermined), "、".join(r["id"] for r in undetermined)))
    if reds:
        return 1
    if strict_warnings and undetermined:
        return 2
    return 0


# ────────────────────────── selftest ──────────────────────────

def selftest():
    tmp = Path(tempfile.mkdtemp(prefix="fixpack_"))
    ch = tmp / "chapters"
    ch.mkdir()
    (ch / "01_A.md").write_text(
        "# 第一章\n\n#### TC-A-01 示例一（P0）\n\n"
        "| 列 | 内容 |\n| --- | --- |\n| 操作步骤 | 1. 点「充值」按钮<br>2. 填金额 |\n"
        "| 预期结果 | 提示「请阅读并同意充值协议」 |\n\n"
        "#### TC-A-02 示例二（P1）\n\n| 列 | 内容 |\n| --- | --- |\n| 预期结果 | 金额显示 1.00 |\n",
        encoding="utf-8")
    (ch / "02_B.md").write_text(
        "# 第二章\n\n#### TC-B-01 示例三（P2）\n\n| 列 | 内容 |\n| --- | --- |\n| 预期结果 | 列表 3 行 |\n",
        encoding="utf-8")
    (ch / "03_C.md").write_text(
        "# 第三章\n\n#### TC-C-01 示例四（P1）\n\n| 列 | 内容 |\n| --- | --- |\n| 预期结果 | 弹窗关闭 |\n",
        encoding="utf-8")
    (ch / "04_D.md").write_text(
        "# 第四章\n\n#### TC-D-01 示例五（P2）\n\n| 列 | 内容 |\n| --- | --- |\n| 预期结果 | 导出 5 行 |\n",
        encoding="utf-8")

    cases = []
    # 1) 全锚点通过（含跨单元格片段）
    ok = [{"id": "F1", "severity": "硬性", "file": "01_A.md", "tc": "TC-A-01",
           "snippet": "点「充值」按钮填金额", "fix": "拆两步", "source": "门禁B·轮1"}]
    rc = run(pack=_write(tmp / "ok.jsonl", ok), chapter_dir=str(ch), as_json=True)
    cases.append(("全锚点通过", rc == 0))
    # 2) 缺片段
    bad1 = [{"id": "F2", "severity": "硬性", "file": "01_A.md", "tc": "TC-A-01", "snippet": "", "fix": "x"}]
    rc = run(pack=_write(tmp / "bad1.jsonl", bad1), chapter_dir=str(ch), as_json=True)
    cases.append(("缺片段判红", rc == 1))
    # 3) 文件不存在
    bad2 = [{"id": "F3", "severity": "建议", "file": "99_无.md", "tc": "TC-A-01", "snippet": "x"}]
    rc = run(pack=_write(tmp / "bad2.jsonl", bad2), chapter_dir=str(ch), as_json=True)
    cases.append(("文件不存在判红", rc == 1))
    # 4) TC 不在文件
    bad3 = [{"id": "F4", "severity": "建议", "file": "01_A.md", "tc": "TC-Z-99", "snippet": "点"}]
    rc = run(pack=_write(tmp / "bad3.jsonl", bad3), chapter_dir=str(ch), as_json=True)
    cases.append(("TC 不存在判红", rc == 1))
    # 5) 片段不在该 TC 块（锚点错位：TC-A-02 的片段放到 TC-A-01）
    bad4 = [{"id": "F5", "severity": "硬性", "file": "01_A.md", "tc": "TC-A-01", "snippet": "金额显示1.00"}]
    rc = run(pack=_write(tmp / "bad4.jsonl", bad4), chapter_dir=str(ch), as_json=True)
    cases.append(("锚点错位判红", rc == 1))
    # 6) 严重度非法
    bad5 = [{"id": "F6", "severity": "特急", "file": "01_A.md", "tc": "TC-A-01", "snippet": "点"}]
    rc = run(pack=_write(tmp / "bad5.jsonl", bad5), chapter_dir=str(ch), as_json=True)
    cases.append(("严重度非法判红", rc == 1))
    # 7) 重复项→黄，不阻断
    dup = [{"id": "F7", "severity": "建议", "file": "01_A.md", "tc": "TC-A-01", "snippet": "点「充值」按钮", "fix": "a"},
           {"id": "F8", "severity": "建议", "file": "01_A.md", "tc": "TC-A-01", "snippet": "点「充值」按钮", "fix": "b"}]
    rc = run(pack=_write(tmp / "dup.jsonl", dup), chapter_dir=str(ch), as_json=True)
    cases.append(("重复项只黄不红", rc == 0))
    # 8) ≥4 文件 → 并行建议 ≥2 个代理
    many = [{"id": "F%d" % i, "severity": "建议", "file": f, "tc": tc, "snippet": sn, "fix": "x"}
            for i, (f, tc, sn) in enumerate(
                [("01_A.md", "TC-A-01", "点「充值」"), ("01_A.md", "TC-A-02", "金额显示"),
                 ("02_B.md", "TC-B-01", "列表 3 行"), ("03_C.md", "TC-C-01", "弹窗关闭"),
                 ("04_D.md", "TC-D-01", "导出 5 行")], 1)]
    import io as _io
    from contextlib import redirect_stdout
    buf = _io.StringIO()
    with redirect_stdout(buf):
        rc = run(pack=_write(tmp / "many.jsonl", many), chapter_dir=str(ch), as_json=True)
    data = json.loads(buf.getvalue())
    cases.append(("≥4 文件并行建议", rc == 0 and data["agents"] >= 2))
    # 9) Markdown 表格解析
    md = tmp / "list.md"
    md.write_text(
        "| 编号 | 严重度 | 文件 | TC | 原文片段 | 改法 |\n| --- | --- | --- | --- | --- | --- |\n"
        "| F9 | 硬性 | 01_A.md | TC-A-02 | 金额显示 | 补千分位 |\n", encoding="utf-8")
    rc = run(md=str(md), chapter_dir=str(ch), as_json=True)
    cases.append(("Markdown 表格解析", rc == 0))
    # 10) 告警未定性 → 头部计数；--strict-warnings 退出 2
    warn = [{"id": "W1", "severity": "告警", "file": "01_A.md", "tc": "TC-A-01",
             "snippet": "点「充值」按钮", "fix": "补断言"}]
    buf = _io.StringIO()
    with redirect_stdout(buf):
        rc = run(pack=_write(tmp / "warn.jsonl", warn), chapter_dir=str(ch), out=str(tmp / "warn.md"))
    cases.append(("未定性告警头部计数", rc == 0 and "未定性告警 1 条" in buf.getvalue()))
    buf = _io.StringIO()
    with redirect_stdout(buf):
        rc = run(pack=_write(tmp / "warn.jsonl", warn), chapter_dir=str(ch),
                 out=str(tmp / "warn.md"), strict_warnings=True)
    cases.append(("--strict-warnings 退出 2", rc == 2 and "[黄] 未定性告警 1 条" in buf.getvalue()))
    # 11) 告警已定性（下轮焦点）→ 未定性 0，不拦
    warn2 = [{"id": "W2", "severity": "告警", "file": "01_A.md", "tc": "TC-A-01",
              "snippet": "点「充值」按钮", "fix": "补断言", "disposition": "下轮必查焦点"}]
    buf = _io.StringIO()
    with redirect_stdout(buf):
        rc = run(pack=_write(tmp / "warn2.jsonl", warn2), chapter_dir=str(ch),
                 out=str(tmp / "warn2.md"), strict_warnings=True)
    cases.append(("告警已定性不拦", rc == 0 and "未定性告警 0 条" in buf.getvalue()))

    bad = 0
    for name, okk in cases:
        print(("PASS " if okk else "FAIL ") + name)
        bad += 0 if okk else 1
    print("---- %d/%d 通过 ----" % (len(cases) - bad, len(cases)))
    return 0 if bad == 0 else 1


def _write(p: Path, items):
    p.write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in items) + "\n", encoding="utf-8")
    return str(p)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pack", help="JSONL 或 JSON 数组")
    ap.add_argument("--md", help="Markdown 表格清单")
    ap.add_argument("--chapter-dir", default="", help="分章源目录（锚点文件解析根）")
    ap.add_argument("--out", help="修复包 markdown 输出路径")
    ap.add_argument("--json", action="store_true", help="输出机器可读 JSON 摘要")
    ap.add_argument("--strict-warnings", action="store_true",
                    help="存在未定性告警时退出 2（用于卡住带告警进下一轮）")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        sys.exit(selftest())
    if not a.pack and not a.md:
        ap.error("需 --pack 或 --md（或 --selftest）")
    sys.exit(run(pack=a.pack, md=a.md, chapter_dir=a.chapter_dir, out=a.out,
                 as_json=a.json, strict_warnings=a.strict_warnings))


if __name__ == "__main__":
    main()
