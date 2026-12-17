# -*- coding: utf-8 -*-
"""selfcheck.py — 一条命令跑全量机检（2026-12-03 立）

只做编排，不重复实现任何判定：每个检查都是既有工具/测试脚本，这里逐个跑、汇总退出码。

用法：
  python selfcheck.py              # 跑全部
  python selfcheck.py --fast       # 跳过耗时项（encoding 全盘扫描、verify_copies 统计）
  python selfcheck.py --json
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
BODY = TOOLS.parent
PACK = BODY.parent
PY = sys.executable


def C(name: str, cmd: list[str], slow: bool = False, cwd: Path | None = None) -> dict:
    return {"name": name, "cmd": cmd, "slow": slow, "cwd": cwd or PACK}


CHECKS = [
    C("hook parity", [PY, "-X", "utf8", str(PACK / "公司包" / "tests" / "hook_parity_test.py")]),
    C("gate 回归", [PY, "-X", "utf8", str(PACK / "公司包" / "tests" / "qa_gate_test.py")]),
    C("闸门自检", [PY, "-X", "utf8", str(TOOLS / "qa_gate.py"), "selftest"]),
    C("技能完整性", [PY, "-X", "utf8", str(TOOLS / "skill_lint.py"), "--check"]),
    C("口径单源", [PY, "-X", "utf8", str(TOOLS / "gen_inventory.py"), "--check"]),
    C("坑库同步", [PY, "-X", "utf8", str(TOOLS / "pitfall_sync.py"), "--check"]),
    C("端口硬编码", [PY, "-X", "utf8", str(TOOLS / "port_lint.py"), "--check"]),
    C("需求库索引", [PY, "-X", "utf8", str(TOOLS / "gen_req_index.py"), "--check"]),
    C("归档期限", [PY, "-X", "utf8", str(TOOLS / "cleanup_archive.py"), "--check"]),
    C("质量度量", [PY, "-X", "utf8", str(TOOLS / "metrics_quality.py"), "--check"]),
    C("凭证明文", [PY, "-X", "utf8", str(TOOLS / "secrets_audit.py"), "--check"]),
    C("通用层防污染", [PY, "-X", "utf8", str(PACK / "手艺包" / "03_检查脚本" / "generic_layer_check.py"),
                     str(PACK / "手艺包"), "--config", str(PACK / "公司包" / "company_wordlist.json")]),
    C("投影漂移", [PY, "-X", "utf8", str(TOOLS / "projection_check.py"), "--check", "--strict"]),
    C("编码与 ps1 BOM", [PY, "-X", "utf8", str(TOOLS / "check_encoding.py"), "--check"], slow=True),
    C("副本角色", [PY, "-X", "utf8", str(TOOLS / "verify_copies.py")], slow=True),
    C("接线", [PY, "-X", "utf8", str(TOOLS / "rewire.py"), "--status", "--auto"]),
]


def run(a) -> int:
    rows = []
    for c in CHECKS:
        if a.fast and c["slow"]:
            rows.append({"name": c["name"], "exit": None, "note": "skipped(--fast)"})
            continue
        try:
            p = subprocess.run(c["cmd"], cwd=str(c["cwd"]), capture_output=True, text=True,
                               encoding="utf-8", errors="replace", timeout=600)
            tail = [ln for ln in (p.stdout or "").splitlines() if ln.strip()][-2:]
            rows.append({"name": c["name"], "exit": p.returncode, "tail": tail})
        except Exception as e:  # noqa: BLE001
            rows.append({"name": c["name"], "exit": -1, "tail": [f"{type(e).__name__}: {e}"]})

    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=2))
    else:
        print(f"{'检查':16} {'结果':6} 尾行")
        for r in rows:
            if r["exit"] is None:
                print(f"{r['name']:16} SKIP   {r.get('note','')}")
                continue
            status = "OK" if r["exit"] == 0 else f"RED({r['exit']})"
            last = (r.get("tail") or [""])[-1][:90]
            print(f"{r['name']:16} {status:6} {last}")
        red = [r for r in rows if r["exit"] not in (0, None)]
        print(f"\n合计 {len(rows)} 项：OK {sum(1 for r in rows if r['exit'] == 0)} / "
              f"SKIP {sum(1 for r in rows if r['exit'] is None)} / RED {len(red)}")
    red = [r for r in rows if r["exit"] not in (0, None)]
    return 1 if red else 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="selfcheck", description="全量机检编排器")
    ap.add_argument("--fast", action="store_true")
    ap.add_argument("--json", action="store_true")
    return run(ap.parse_args(argv))


if __name__ == "__main__":
    sys.exit(main())
