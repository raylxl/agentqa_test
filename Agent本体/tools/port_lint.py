# -*- coding: utf-8 -*-
"""port_lint.py — 端口硬编码闸（P1-5 收敛的"防回潮"机检）

规则：
1. **核心入口脚本**里出现端口字面量（代码行，非注释）= 红；
2. 其余历史脚本（一次性探针/审计/抓取）允许保留，但**代码行总数不得超过基线**——
   新增一个写死端口的脚本就红，逼着新代码走 `ports.js` / `port_registry.json`；
3. 注释里的端口说明不算（文档提及是好事）。

用法：
  python port_lint.py            # 体检并打印
  python port_lint.py --check    # 红即 exit 1
  python port_lint.py --write-baseline
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agent_paths  # noqa: E402

JT = Path(agent_paths.resolve("jt_chrome") or "D:/tester/ZCodetest/jt_chrome")
BASELINE = JT / "port_lint_baseline.json"
PORT = "9333"
CORE = [
    "browser_pool.js",
    "cdp_eval.js",
    "chrome_jt_open_menu.js",
    "pw_layered/cdp_pool.js",
    "ports.js",
]
SKIP_DIRS = {"node_modules", ".chrome-cdp", ".headless", "profile9336", "pw_layered/apicap", "_archive"}
COMMENT_PREFIX = ("//", "*", "/*", "#", "<!--", "--")
# 一次性用例正文修复脚本：9333 只出现在用例文本（"9333 环境"），不是 CDP 端口调用；
# 2026-12-08 收口 5 行误报，避免把真实新增硬编码一起合法化（故不抬高基线，只按文件白名单）。
ALLOW_FILES = {
    "fix_round2_account.py": "一次性用例文本修复脚本：9333 为用例正文描述，非端口调用",
    "fix_round3_account.py": "一次性用例文本修复脚本：9333 为用例正文描述，非端口调用",
    "_add_base_sheet.py": "一次性 Excel 基础数据表生成脚本：9333 为表格文本里的环境标注（菜单实测/线上 URL），非端口调用",
}


def iter_files(root: Path):
    for p in root.rglob("*"):
        if not p.is_file() or p.suffix.lower() not in (".js", ".cjs", ".mjs", ".py", ".ps1"):
            continue
        parts = set(p.relative_to(root).parts)
        if parts & SKIP_DIRS or any(x.startswith(".chrome-cdp") for x in parts):
            continue
        yield p


def _allowed(rel: str, line: str) -> str | None:
    """两类"看起来是硬编码、其实是契约"的例外，必须逐类给理由（不给就红）。

    1. 模板改写：`tpl.replace(/9333/g, port)`——改的是**别的脚本的文本**，不是自己连哪个端口；
    2. 单一真源本身：`ports.js` 的兜底值（注册表读不到时的最后防线）。
    """
    if "port-lint:allow" in line:
        return "行内标注"
    if rel in ALLOW_FILES:
        return ALLOW_FILES[rel]
    if rel == "browser_pool.js" and "replace(" in line and PORT in line:
        return "模板替换（改写 launch/login 脚本文本，非端口使用）"
    if "launch_chrome_9333.ps1" in line:
        return "模板文件名（不是端口）"
    if rel == "ports.js":
        return "单一真源的兜底值"
    return None


def scan(root: Path) -> dict:
    code_lines: list[dict] = []
    comment_lines = 0
    allowed_lines: list[dict] = []
    per_file: dict[str, int] = {}
    for p in iter_files(root):
        try:
            txt = p.read_text(encoding="utf-8-sig", errors="replace")
        except Exception:
            continue
        for i, line in enumerate(txt.splitlines(), 1):
            if PORT not in line:
                continue
            s = line.strip()
            if s.startswith(COMMENT_PREFIX):
                comment_lines += 1
                continue
            rel = str(p.relative_to(root)).replace("\\", "/")
            why = _allowed(rel, line)
            if why:
                allowed_lines.append({"file": rel, "line": i, "why": why})
                continue
            code_lines.append({"file": rel, "line": i, "text": s[:120]})
            per_file[rel] = per_file.get(rel, 0) + 1
    core_hits = {rel: per_file.get(rel, 0) for rel in CORE if per_file.get(rel, 0)}
    return {
        "code_lines": len(code_lines),
        "comment_lines": comment_lines,
        "allowed_lines": len(allowed_lines),
        "allowed": allowed_lines,
        "files": len(per_file),
        "core_hits": core_hits,
        "per_file_top": dict(sorted(per_file.items(), key=lambda kv: -kv[1])[:10]),
        "details": code_lines,
    }


def check_partition(jt: Path) -> list[str]:
    """端口段分区（2026-12-03 用户拍板）：92xx = 非 Chrome 宿主（WorkBuddy/Edge 等），93xx = Chrome 独占。

    注册表里出现"93xx 归别人"或"92xx 归我们"都算红——否则又会出现 9336 被 Edge 占用那种撞车。
    """
    reg = jt / "port_registry.json"
    if not reg.is_file():
        return [f"缺少注册表：{reg}"]
    try:
        ports = json.loads(reg.read_text(encoding="utf-8")).get("ports", {})
    except Exception as e:  # noqa: BLE001
        return [f"注册表解析失败：{e}"]
    reds = []
    for k, v in ports.items():
        try:
            n = int(k)
        except ValueError:
            continue
        owner = (v or {}).get("owner", "")
        if n >= 9300 and owner == "other":
            reds.append(f"{n} 落在 Chrome 段（93xx）但 owner=other")
        if 9200 <= n < 9300 and owner != "other":
            reds.append(f"{n} 落在非 Chrome 段（92xx）但 owner={owner!r}，应标 other")
    return reds


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="port_lint", description="端口硬编码闸")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--write-baseline", action="store_true")
    a = ap.parse_args(argv)

    res = scan(JT)
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    print(f"端口 {PORT} 字面量：代码行 {res['code_lines']}（涉及 {res['files']} 文件）/ 注释行 {res['comment_lines']}")
    print(f"核心入口脚本命中：{res['core_hits'] or '0（已全部走 ports.js）'}")
    for f, n in list(res["per_file_top"].items())[:5]:
        print(f"  遗留 {n:3d}  {f}")

    if a.write_baseline:
        BASELINE.write_text(json.dumps(
            {"port": PORT, "code_lines": res["code_lines"], "files": res["files"],
             "note": "历史一次性探针允许保留；核心入口必须为 0；新增脚本不得抬高本基线"},
            ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[write] {BASELINE}")
        return 0

    if a.check:
        reds = []
        if res["core_hits"]:
            reds.append(f"核心入口仍有硬编码：{res['core_hits']}")
        reds += check_partition(JT)
        base = json.loads(BASELINE.read_text(encoding="utf-8")) if BASELINE.is_file() else None
        if base is None:
            reds.append("缺少基线文件（先 --write-baseline）")
        elif res["code_lines"] > base["code_lines"]:
            reds.append(f"代码行 {res['code_lines']} > 基线 {base['code_lines']}：有新增硬编码")
        elif res["code_lines"] < base["code_lines"]:
            print(f"  NOTE 比基线少 {base['code_lines'] - res['code_lines']} 行——顺手 --write-baseline 收口")
        for r in reds:
            print(f"  RED  {r}")
        print(f"  {'结论：无新增硬编码' if not reds else '结论：需处置'}")
        return 1 if reds else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
