# -*- coding: utf-8 -*-
"""h1_calibration.py — P1-7 / H-1「单号口径」实测器（两种输入各跑一次，出证据）

背景：`zbase-log-query` 的两版 SKILL 曾自相矛盾——一处说"1794923846 → 2.6 万条模糊命中爆炸"，
另一处说"18 命中=精确"。判据（v3 §5.H）：**短数字单号** 与 **完整 wbmsEventConsumerId** 各跑一次，
分别记命中数；若 A≈2.6 万、B 精确，则两版各对各自输入，不是冲突，只需在 SKILL 里写清输入类型。

前置：9338 已登录 ZBASE（`need-user-scan` 时须人工扫码，本脚本会先检查并直接报阻断）。
用法：
  python h1_calibration.py --short 1794923846 --full <完整ID> [--days 3]
  python h1_calibration.py --short 1794923846 --full <完整ID> --write   # 写证据文件
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agent_paths  # noqa: E402

JT = Path(agent_paths.resolve("jt_chrome") or "D:/tester/ZCodetest/jt_chrome")
_PKG = Path(__file__).resolve().parents[2]
SKILL = _PKG / "公司包" / "skills" / "zbase-log-query" / "scripts" / "zlog_query.js"
OUT_DIR = Path(agent_paths.resolve("ai_test") or "D:/tester/ZCodetest/AiTest")


def cdp_alive(port: int = 9338) -> str | None:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=3) as r:
            return json.loads(r.read().decode("utf-8")).get("Browser")
    except Exception:
        return None


def run_query(app: str, keyword: str, days: int) -> dict:
    cmd = ["node", str(SKILL), app, keyword, str(days)]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=600, encoding="utf-8", errors="replace")
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "cmd": " ".join(cmd), "error": f"{type(e).__name__}: {e}"}
    text = (p.stdout or "") + (p.stderr or "")
    hits = None
    m = re.search(r'"total"\s*:\s*"?([\d,]+)"?', text)
    if m:
        hits = int(m.group(1).replace(",", ""))
    else:
        for pat in (r"共计\s*([\d,]+)\s*次命中", r"命中\s*[=:：]?\s*([\d,]+)"):
            m = re.search(pat, text)
            if m:
                hits = int(m.group(1).replace(",", ""))
                break
    return {"ok": p.returncode == 0, "cmd": " ".join(cmd), "exit": p.returncode,
            "hits": hits, "head": "\n".join(text.splitlines()[:15])}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="h1_calibration", description="单号口径实测")
    ap.add_argument("--short", required=True, help="短数字单号，如 1794923846")
    ap.add_argument("--full", required=True, help="完整 wbmsEventConsumerId（含字母前缀）")
    ap.add_argument("--app", default="ztocc-phecda-quote-wbms-mq")
    ap.add_argument("--days", type=int, default=3)
    ap.add_argument("--write", action="store_true")
    a = ap.parse_args(argv)

    ver = cdp_alive()
    if not ver:
        print("BLOCKED 9338 未在听：先 `powershell -File jt_chrome\\launch_chrome.ps1 -Port 9338`")
        return 3
    print(f"9338: {ver}")

    short = run_query(a.app, a.short, a.days)
    full = run_query(a.app, a.full, a.days)
    for label, r in (("A 短数字", short), ("B 完整ID", full)):
        print(f"\n[{label}] {r['cmd']}")
        print(f"  exit={r.get('exit')} 命中={r.get('hits')} ok={r['ok']}")
        if r.get("head"):
            print("  " + r["head"].replace("\n", "\n  ")[:600])

    if short.get("hits") is None or full.get("hits") is None:
        print("\n结论：命中数未能自动解析（看上面原始输出）；把两个数字抄进 SKILL，或重跑带 --write 存原始输出")
        verdict = "未定（命中数未解析）"
    elif short["hits"] > 1000 and full["hits"] < 100:
        verdict = "两种输入对各自场景都正确：短数字=模糊命中爆炸，完整ID=精确查询（写清输入类型即可，不是口径冲突）"
    elif abs(short["hits"] - full["hits"]) < max(5, short["hits"] * 0.1):
        verdict = "两种输入命中数接近：按实测值改写 SKILL 并注明证据"
    else:
        verdict = "两次都有大量无关命中：查 zlog_query 参数，另立问题"
    print(f"\n判据结论：{verdict}")

    if a.write:
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        f = OUT_DIR / f"H1_单号口径实测_{dt.date.today():%Y%m%d}.md"
        f.write_text(
            "\n".join([
                "# H-1 单号口径实测（自动生成）",
                "",
                f"- 时间：{dt.datetime.now().astimezone().isoformat(timespec='seconds')}",
                f"- 应用：`{a.app}`　天数：{a.days}",
                f"- 短数字 `{a.short}` → 命中 {short.get('hits')}（exit={short.get('exit')}）",
                f"- 完整ID `{a.full}` → 命中 {full.get('hits')}（exit={full.get('exit')}）",
                f"- 判据：{verdict}",
                "",
                "## 原始输出（A 短数字）",
                "```",
                short.get("head", ""),
                "```",
                "## 原始输出（B 完整ID）",
                "```",
                full.get("head", ""),
                "```",
            ]) + "\n", encoding="utf-8")
        print(f"[write] {f}")
    return 0 if (short["ok"] and full["ok"]) else 1


if __name__ == "__main__":
    sys.exit(main())
