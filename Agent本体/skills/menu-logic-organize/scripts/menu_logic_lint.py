# -*- coding: utf-8 -*-
"""menu_logic_lint.py — 菜单功能逻辑文档命名/骨架/证据/链接机检。

规则正本：《菜单功能逻辑文档标准_v1.md》。

用法：
  python -X utf8 menu_logic_lint.py <文件或目录> [...] [--strict] [--json]
  python -X utf8 menu_logic_lint.py --selftest

默认 WARN 模式：只输出红黄项，exit 0；--strict 时存在红项 exit 1。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
import urllib.parse
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

DOC_TYPES = ("菜单功能逻辑", "菜单逆向稿", "当前实现说明")
LOGIC_HEADINGS = [
    "〇、结论摘要",
    "一、范围、菜单与入口",
    "二、接口与调用链",
    "三、页面与交互逻辑",
    "四、状态、枚举与业务规则",
    "五、数据模型与表关系",
    "六、上下游、异步任务与外部系统",
    "七、差异、风险与待确认",
    "八、证据索引",
    "九、修订记录",
]
INDEX_HEADINGS = [
    "一、范围",
    "二、菜单清单",
    "三、文档映射",
    "四、缺口与待办",
    "五、修订记录",
]
BUTTON_HEADINGS = [
    "一、动作矩阵",
    "二、缺口与待核实",
    "三、修订记录",
]
EVIDENCE_TAGS = ("[实测]", "[源码]", "[需求]", "[推断]", "[待核实]")

CARD_LOGIC = (
    "文档类型", "当前版本", "更新日期", "适用范围",
    "代码基线", "界面基线", "证据目录", "核验状态",
)
CARD_INDEX_BUTTON = ("文档类型", "当前版本", "更新日期", "适用范围", "核验状态")

NAME_MEMBER = re.compile(
    r"^(?P<num>\d{2})_(?P<menu>.+)_(?P<type>菜单功能逻辑|菜单逆向稿|当前实现说明)_v(?P<ver>\d+)\.md$"
)
NAME_STANDALONE = re.compile(
    r"^(?P<scope>.+)_(?P<type>菜单功能逻辑|菜单逆向稿|当前实现说明)_v(?P<ver>\d+)\.md$"
)
NAME_INDEX_ROOT = re.compile(r"^(?:00_)?(?:(?P<scope>.+)_)?菜单逻辑索引_v(?P<ver>\d+)\.md$")
NAME_INDEX_FOLDER = re.compile(r"^00_索引\.md$")
NAME_BUTTON = re.compile(r"^.+_按钮级矩阵(?:_.+)?_v(?P<ver>\d+)\.(?:md|csv)$")
VERSION_DIR = re.compile(r"_v\d+$")
HEADING_RX = re.compile(r"^##\s+(.+?)\s*$", re.M)
CARD_RX = re.compile(r"^>\s*([^：:\n]+)[：:]\s*(.*?)\s*$", re.M)
LINK_RX = re.compile(r"\[[^\]]*\]\(([^)\n]+)\)")

SKIP_DIRS = {"历史版本", "00_文档治理", "_归档区", "node_modules", "__pycache__", ".git"}
LEGACY_TOKENS = (
    "菜单功能逻辑", "菜单逆向稿", "当前实现说明", "当前实现逻辑",
    "菜单逻辑索引", "按钮级矩阵", "菜单逻辑", "独立菜单功能逻辑",
    "全量功能逻辑", "菜单与功能逻辑",
)


def _issue(level: str, code: str, msg: str) -> dict:
    return {"level": level, "code": code, "msg": msg}


def _strip_fences(text: str) -> str:
    out, fenced = [], False
    for ln in text.splitlines():
        if re.match(r"^\s*(```|~~~)", ln):
            fenced = not fenced
            continue
        if not fenced:
            out.append(ln)
    return "\n".join(out)


def _parse_card(text: str) -> dict:
    card = {}
    for m in CARD_RX.finditer(text):
        k = m.group(1).strip()
        v = m.group(2).strip()
        if k and k not in card:
            card[k] = v
    return card


def _version_num(s: str) -> int | None:
    m = re.search(r"v(\d+)", s or "", re.I)
    return int(m.group(1)) if m else None


def _headings(text: str) -> list[tuple[int, str]]:
    rows = []
    for i, ln in enumerate(text.splitlines(), 1):
        if ln.startswith("## ") and not ln.startswith("### "):
            rows.append((i, ln[3:].strip()))
    return rows


def _check_headings(text: str, required: list[str], allow_appendix: bool) -> list[dict]:
    issues = []
    actual = _headings(text)
    names = [n for _, n in actual]
    pos = -1
    for req in required:
        try:
            idx = names.index(req, pos + 1)
        except ValueError:
            issues.append(_issue("RED", "HEADING", f"缺固定章节「## {req}」或顺序错误"))
            continue
        pos = idx
    last = names[-1] if names else ""
    if required and last != required[-1]:
        issues.append(_issue("RED", "HEADING", f"最后一节必须是「## {required[-1]}」，实际为「{last or '无'}」"))
    if allow_appendix:
        allowed = set(required)
        for n in names:
            if n in allowed or re.match(r"^附[一二三四五六七八九十\d]*、", n):
                continue
            issues.append(_issue("RED", "HEADING", f"非标准章节「## {n}」（可选附录须以「## 附...、」开头）"))
    else:
        if names != required:
            extras = [n for n in names if n not in required]
            if extras:
                issues.append(_issue("RED", "HEADING", f"多余章节：{extras}"))
    return issues


def _check_version_row(text: str, revision_heading: str, ver: int) -> list[dict]:
    idx = text.find(f"## {revision_heading}")
    if idx < 0:
        return []
    tail = text[idx:]
    if re.search(rf"^\|\s*v{ver}\s*\|", tail, re.M | re.I):
        return []
    return [_issue("RED", "REVISION", f"修订记录缺当前版本行「| v{ver} | ... |」")]


def _check_db_column(text: str) -> list[dict]:
    """§五 数据表清单须含「数据库/实例」列且非空（标准 §3.1）。"""
    lines, on = [], False
    for ln in text.splitlines():
        if ln.startswith("## "):
            if on:
                break
            on = ln[3:].strip() == "五、数据模型与表关系"
            continue
        if on:
            lines.append(ln)
    tables, cur = [], None
    for ln in lines:
        if ln.strip().startswith("|"):
            cur = (cur or []) + [ln.strip()]
        elif cur is not None:
            tables.append(cur)
            cur = None
    if cur is not None:
        tables.append(cur)
    issues = []
    for rows in tables:
        cols = [c.strip() for c in rows[0].strip("|").split("|")]
        if not any("表名" in c or c in ("表", "数据表") for c in cols):
            continue
        db_idx = next((i for i, c in enumerate(cols)
                       if any(k in c.lower() for k in ("数据库", "库名", "实例", "schema", "库"))), None)
        if db_idx is None:
            issues.append(_issue("RED", "DB_TABLE", f"§五 数据表清单表头缺「数据库/实例」列：{rows[0]}"))
            continue
        for r in rows[2:]:
            cells = [c.strip() for c in r.strip("|").split("|")]
            if db_idx >= len(cells) or not cells[db_idx]:
                issues.append(_issue("RED", "DB_TABLE", f"§五 数据表「{cells[1] if len(cells) > 1 else r}」数据库/实例列为空（未核实写 [待核实]）"))
    return issues


def _check_links(path: Path, text: str) -> list[dict]:
    issues = []
    body = _strip_fences(text)
    for m in LINK_RX.finditer(body):
        raw = m.group(1).strip()
        if raw.startswith("<") and ">" in raw:
            raw = raw[1:raw.index(">")]
        elif '"' in raw:
            raw = raw.split('"', 1)[0].strip()
        raw = raw.strip()
        if not raw or raw.startswith(("#", "http://", "https://", "mailto:", "tel:")):
            continue
        if "{" in raw or "}" in raw:
            continue
        target = raw.split("#", 1)[0]
        if not target or target.startswith("data:"):
            continue
        target = urllib.parse.unquote(target)
        p = Path(target)
        if not (re.match(r"^[A-Za-z]:[\\/]", target) or target.startswith(("/", "\\"))):
            p = path.parent / target
        try:
            ok = p.exists()
        except OSError:
            ok = False
        if not ok:
            issues.append(_issue("RED", "LINK", f"本地链接不可达：{raw}"))
    return issues


def _classify(path: Path) -> tuple[str | None, dict, list[dict]]:
    name = path.name
    issues = []
    if name == "00_索引.md":
        return "index", {"version": None}, issues
    m = NAME_INDEX_ROOT.match(name)
    if m:
        return "index", {"version": int(m.group("ver"))}, issues
    m = NAME_BUTTON.match(name)
    if m:
        return "button", {"version": int(m.group("ver"))}, issues
    if path.suffix.lower() == ".md":
        m = NAME_MEMBER.match(name)
        if not m:
            m = NAME_STANDALONE.match(name)
        if m:
            return "logic", {"version": int(m.group("ver")), "type": m.group("type")}, issues
    issues.append(_issue(
        "RED", "NAMING",
        "文件名不符模板：逻辑文档=「{范围}_{菜单或菜单组}_{类型}_v{N}.md」或范围目录内「{NN}_{菜单}_{类型}_v{N}.md」；"
        "索引=「00_菜单逻辑索引_v{N}.md」/「00_索引.md」；按钮矩阵=「..._按钮级矩阵_..._v{N}.md/.csv」",
    ))
    return None, {}, issues


def _check_parent_versions(path: Path) -> list[dict]:
    issues = []
    for part in path.resolve().parts[:-1]:
        if part == "历史版本":
            continue
        if VERSION_DIR.search(part):
            issues.append(_issue("RED", "DIR_VERSION", f"目录名不得带版本号：{part}"))
    return issues


def lint_file(path: Path) -> dict:
    path = Path(path)
    kind, meta, issues = _classify(path)
    issues += _check_parent_versions(path)
    result = {"path": str(path), "kind": kind or "unknown", "version": meta.get("version"),
              "issues": issues, "tags": {}}
    if kind is None:
        return result
    if path.suffix.lower() == ".csv":
        return result
    try:
        text = path.read_text(encoding="utf-8")
    except Exception as e:  # noqa: BLE001
        result["issues"].append(_issue("RED", "READ", f"无法按 UTF-8 读取：{e}"))
        return result
    card = _parse_card(text)
    ver = meta.get("version")
    if kind == "logic":
        for k in CARD_LOGIC:
            if not card.get(k):
                result["issues"].append(_issue("RED", "CARD", f"文档卡缺「{k}」"))
        if card.get("文档类型") and card["文档类型"] != meta.get("type"):
            result["issues"].append(_issue(
                "RED", "CARD_TYPE",
                f"文档卡类型「{card['文档类型']}」≠ 文件名类型「{meta.get('type')}」",
            ))
        card_ver = _version_num(card.get("当前版本", ""))
        if ver is not None and card_ver != ver:
            result["issues"].append(_issue(
                "RED", "VERSION",
                f"文档卡当前版本「{card.get('当前版本', '')}」≠ 文件名 v{ver}",
            ))
        result["issues"] += _check_headings(text, LOGIC_HEADINGS, allow_appendix=True)
        result["issues"] += _check_db_column(text)
        if ver is not None:
            result["issues"] += _check_version_row(text, "九、修订记录", ver)
        tags = {t: text.count(t) for t in EVIDENCE_TAGS}
        result["tags"] = tags
        if not any(tags.values()):
            result["issues"].append(_issue("RED", "EVIDENCE", "缺证据标签（[实测]/[源码]/[需求]/[推断]/[待核实]）"))
    elif kind == "index":
        for k in CARD_INDEX_BUTTON:
            if not card.get(k):
                result["issues"].append(_issue("RED", "CARD", f"文档卡缺「{k}」"))
        result["issues"] += _check_headings(text, INDEX_HEADINGS, allow_appendix=False)
        card_ver = _version_num(card.get("当前版本", ""))
        if ver is not None and card_ver != ver:
            result["issues"].append(_issue(
                "RED", "VERSION",
                f"文档卡当前版本「{card.get('当前版本', '')}」≠ 文件名 v{ver}",
            ))
        if card_ver is not None:
            result["issues"] += _check_version_row(text, "五、修订记录", card_ver)
    elif kind == "button":
        for k in CARD_INDEX_BUTTON:
            if not card.get(k):
                result["issues"].append(_issue("WARN", "CARD", f"文档卡缺「{k}」"))
        result["issues"] += _check_headings(text, BUTTON_HEADINGS, allow_appendix=False)
        card_ver = _version_num(card.get("当前版本", ""))
        if ver is not None and card_ver is not None and card_ver != ver:
            result["issues"].append(_issue(
                "RED", "VERSION",
                f"文档卡当前版本「{card.get('当前版本', '')}」≠ 文件名 v{ver}",
            ))
        if ver is not None:
            result["issues"] += _check_version_row(text, "三、修订记录", ver)
        tags = {t: text.count(t) for t in EVIDENCE_TAGS}
        result["tags"] = tags
        if not any(tags.values()):
            result["issues"].append(_issue("WARN", "EVIDENCE", "按钮级矩阵未出现证据标签"))
    result["issues"] += _check_links(path, text)
    return result


def _is_candidate(path: Path) -> bool:
    if path.suffix.lower() == ".csv":
        return bool(NAME_BUTTON.match(path.name))
    if path.suffix.lower() != ".md":
        return False
    if path.name == "00_索引.md":
        return "菜单" in path.parent.name
    return any(tok in path.name for tok in LEGACY_TOKENS)


def collect_paths(inputs: list[str]) -> tuple[list[Path], list[str]]:
    files, errors = [], []
    for raw in inputs:
        p = Path(raw)
        if not p.exists():
            errors.append(f"路径不存在：{raw}")
            continue
        if p.is_file():
            files.append(p)
            continue
        for child in sorted(p.rglob("*")):
            if not child.is_file():
                continue
            parts = set(child.parts)
            if parts & SKIP_DIRS or any(part.startswith(".") for part in child.relative_to(p).parts):
                continue
            if _is_candidate(child):
                files.append(child)
    return files, errors


def _sample_logic(ver: int = 1, typ: str = "菜单功能逻辑", evidence: bool = True,
                  drop_heading: str | None = None, link: str | None = None,
                  card_ver: int | None = None) -> str:
    heads = [h for h in LOGIC_HEADINGS if h != drop_heading]
    lines = [
        f"# 某中心 · 订单管理 · {typ} v{ver}",
        "",
        f"> 文档类型：{typ}",
        f"> 当前版本：v{card_ver if card_ver is not None else ver}",
        "> 更新日期：2026-12-17",
        "> 适用范围：某中心/订单/订单管理",
        "> 代码基线：repo@main@abc1234",
        "> 界面基线：测试环境/某租户/2026-12-17",
        "> 证据目录：无",
        "> 核验状态：已核实 1 项 / 推断 0 项 / 待核实 0 项",
        "",
    ]
    body = {
        "〇、结论摘要": "结论。[源码]",
        "一、范围、菜单与入口": "入口与范围。",
        "二、接口与调用链": "接口链路。",
        "三、页面与交互逻辑": "页面逻辑。",
        "四、状态、枚举与业务规则": "状态规则。",
        "五、数据模型与表关系": "| 数据库/实例 | 表名 | 角色 | 读写 | 用途/关键字段 | 证据 |\n| --- | --- | --- | --- | --- | --- |\n| pwqsdb | t_demo | 主表 | 读写 | id | 源码:Demo:1 |",
        "六、上下游、异步任务与外部系统": "上下游。",
        "七、差异、风险与待确认": "无。",
        "八、证据索引": "源码位置。",
        "九、修订记录": f"| 版本 | 日期 | 说明 |\n| --- | --- | --- |\n| v{ver} | 2026-12-17 | 首版 |",
    }
    for h in heads:
        lines += [f"## {h}", "", body[h], ""]
    if link:
        lines += ["[证据](" + link + ")", ""]
    if not evidence:
        lines = [ln.replace("[源码]", "源码位置") for ln in lines]
    return "\n".join(lines).rstrip() + "\n"


def _sample_index(ver: int = 1) -> str:
    return "\n".join([
        "# 菜单逻辑索引 v1",
        "",
        "> 文档类型：菜单逻辑索引",
        f"> 当前版本：v{ver}",
        "> 更新日期：2026-12-17",
        "> 适用范围：需求文档/03_实现与逻辑",
        "> 核验状态：盘点完成",
        "",
        "## 一、范围", "", "范围。", "",
        "## 二、菜单清单", "", "清单。", "",
        "## 三、文档映射", "", "映射。", "",
        "## 四、缺口与待办", "", "无。", "",
        "## 五、修订记录", "", "| 版本 | 日期 | 说明 |",
        "| --- | --- | --- |", f"| v{ver} | 2026-12-17 | 首版 |", "",
    ])


def _sample_button() -> str:
    return "\n".join([
        "# 某中心 · 26菜单 · 按钮级矩阵 v1",
        "",
        "> 文档类型：按钮级矩阵",
        "> 当前版本：v1",
        "> 更新日期：2026-12-17",
        "> 适用范围：某中心/订单管理",
        "> 核验状态：已核实",
        "",
        "## 一、动作矩阵", "", "| 动作ID | 证据 |", "| --- | --- |", "| A1 | [源码] |", "",
        "## 二、缺口与待核实", "", "无。", "",
        "## 三、修订记录", "", "| 版本 | 日期 | 说明 |",
        "| --- | --- | --- |", "| v1 | 2026-12-17 | 首版 |", "",
    ])


def _selftest() -> int:
    checks = []
    with tempfile.TemporaryDirectory(prefix="menu_logic_lint_") as td:
        root = Path(td)

        def put(name: str, text: str) -> Path:
            p = root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, encoding="utf-8")
            return p

        def has_red(p: Path, code: str) -> bool:
            return any(i["code"] == code and i["level"] == "RED" for i in lint_file(p)["issues"])

        ok_logic = put("某中心_订单管理_菜单功能逻辑_v1.md", _sample_logic())
        checks.append(("valid-logic", not [i for i in lint_file(ok_logic)["issues"] if i["level"] == "RED"]))

        ok_member = put("某中心_菜单逻辑/01_订单管理_菜单逆向稿_v1.md",
                        _sample_logic(typ="菜单逆向稿"))
        checks.append(("valid-member", not [i for i in lint_file(ok_member)["issues"] if i["level"] == "RED"]))

        ok_index = put("00_菜单逻辑索引_v1.md", _sample_index())
        checks.append(("valid-index", not [i for i in lint_file(ok_index)["issues"] if i["level"] == "RED"]))

        ok_button = put("某中心_26菜单_按钮级矩阵_01_订单管理_v1.md", _sample_button())
        checks.append(("valid-button", not [i for i in lint_file(ok_button)["issues"] if i["level"] == "RED"]))

        bad_name = put("某中心_订单管理_独立菜单功能逻辑_v1.md", _sample_logic())
        checks.append(("bad-name", has_red(bad_name, "NAMING")))

        bad_heading = put("某中心_订单管理_当前实现说明_v1.md",
                          _sample_logic(typ="当前实现说明", drop_heading="七、差异、风险与待确认"))
        checks.append(("missing-heading", has_red(bad_heading, "HEADING")))

        bad_ver = put("某中心_订单管理_菜单逆向稿_v1.md",
                      _sample_logic(typ="菜单逆向稿", card_ver=2))
        checks.append(("version-mismatch", has_red(bad_ver, "VERSION")))

        bad_evidence = put("某中心_订单管理_菜单功能逻辑_v2.md",
                           _sample_logic(ver=2, evidence=False))
        checks.append(("missing-evidence", has_red(bad_evidence, "EVIDENCE")))

        bad_link = put("某中心_订单管理_菜单功能逻辑_v3.md",
                       _sample_logic(ver=3, link="missing-file.md"))
        checks.append(("broken-link", has_red(bad_link, "LINK")))

        bad_db = put("某中心_订单管理_菜单功能逻辑_v4.md",
                     _sample_logic(ver=4).replace("| 数据库/实例 |", "| 所属 |"))
        checks.append(("missing-db-column", has_red(bad_db, "DB_TABLE")))

        short_db = put("某中心_订单管理_菜单功能逻辑_v5.md",
                       _sample_logic(ver=5).replace("数据库/实例", "库"))
        checks.append(("db-column-库-ok", not [i for i in lint_file(short_db)["issues"] if i["level"] == "RED"]))

        bad_db_empty = put("某中心_订单管理_菜单逆向稿_v4.md",
                           _sample_logic(ver=4, typ="菜单逆向稿").replace("| pwqsdb |", "|  |"))
        checks.append(("empty-db-cell", has_red(bad_db_empty, "DB_TABLE")))

        bad_dir = put("某中心_菜单逻辑_v1/01_订单管理_菜单功能逻辑_v1.md", _sample_logic())
        checks.append(("versioned-dir", has_red(bad_dir, "DIR_VERSION")))

    ok = sum(1 for _, v in checks if v)
    for name, v in checks:
        print(f"{'PASS' if v else 'FAIL'}  {name}")
    print(f"SELFTEST {ok}/{len(checks)}")
    return 0 if ok == len(checks) else 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="menu_logic_lint", description="菜单功能逻辑文档命名/骨架/证据/链接机检")
    ap.add_argument("paths", nargs="*", help="待检文件或目录")
    ap.add_argument("--strict", action="store_true", help="存在红项时 exit 1")
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    ap.add_argument("--selftest", action="store_true", help="运行内置自检")
    a = ap.parse_args(argv)
    if a.selftest:
        return _selftest()
    if not a.paths:
        print("用法：python -X utf8 menu_logic_lint.py <文件或目录> [...] [--strict] [--json]")
        return 2
    files, errors = collect_paths(a.paths)
    results = [lint_file(p) for p in files]
    red = sum(1 for r in results for i in r["issues"] if i["level"] == "RED") + len(errors)
    warn = sum(1 for r in results for i in r["issues"] if i["level"] == "WARN")
    if a.json:
        print(json.dumps({"files": results, "path_errors": errors, "red": red, "warn": warn},
                         ensure_ascii=False, indent=2))
    else:
        print(f"菜单逻辑机检：文件 {len(results)}｜红 {red}｜黄 {warn}")
        for e in errors:
            print(f"  RED  [PATH] {e}")
        for r in results:
            for i in r["issues"]:
                tag = "RED " if i["level"] == "RED" else "WARN"
                print(f"  {tag} [{i['code']}] {r['path']}：{i['msg']}")
        if not red and not warn:
            print("  结论：全绿")
        elif not a.strict:
            print("  结论：WARN 模式仅报告，加 --strict 时红项失败")
        else:
            print("  结论：存在红项")
    if errors:
        return 1
    return 1 if (a.strict and red) else 0


if __name__ == "__main__":
    sys.exit(main())
