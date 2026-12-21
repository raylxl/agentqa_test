# -*- coding: utf-8 -*-
"""projection_check.py — 本体→手艺包副本「投影漂移」检查（2026-12-08 立）

背景：手艺包 `04_技能包/skills/` 是人工投影，本体一改副本就落后；2026-12-08 体检发现
executor 副本缺 12-07 BLOCKED 硬闸。本工具按 `projection.json` 记录的 source_commit
检查「本体该技能目录在此后是否有提交」，有则提示重新投影。

模式：默认 WARN（--check exit 0）；--strict 红（exit 1）。先 WARN 一周，稳定后转硬门。

用法：
  python projection_check.py --check
  python projection_check.py --check --strict
  python projection_check.py --json
  python projection_check.py --selftest
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parents[2]          # agentqa_test
MANIFEST = PACK / "手艺包" / "04_技能包" / "projection.json"
COPY = PACK / "手艺包" / "04_技能包" / "skills"
BODY = PACK / "Agent本体" / "skills"


def _git(*args: str) -> tuple[int, str]:
    try:
        r = subprocess.run(
            ["git", "-C", str(PACK), *args],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        )
        return r.returncode, (r.stdout or "").strip()
    except Exception as exc:  # noqa: BLE001
        return -1, str(exc)


def _is_junction(p: Path) -> bool:
    try:
        return bool(sys.platform == "win32" and (os.lstat(p).st_file_attributes & 0x400))
    except Exception:
        return False


def check() -> dict:
    if not MANIFEST.is_file():
        return {"error": f"缺少清单：{MANIFEST}", "drift": [], "missing": [], "unregistered": []}
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    skills = data.get("skills") or {}
    excluded = data.get("excluded") or {}
    drift, missing, unregistered = [], [], []
    for name, meta in sorted(skills.items()):
        src = str(meta.get("source_commit") or "").strip()
        if not (COPY / name).is_dir():
            missing.append(name)
            continue
        if not src:
            drift.append({"skill": name, "source": "", "commits": ["未登记 source_commit"]})
            continue
        rc, out = _git("log", "--oneline", f"{src}..HEAD", "--", f"Agent本体/skills/{name}")
        if rc != 0:
            drift.append({"skill": name, "source": src, "commits": [f"git 失败：{out[:120]}"]})
            continue
        commits = [ln for ln in out.splitlines() if ln.strip()]
        if commits:
            drift.append({"skill": name, "source": src, "commits": commits[:8], "count": len(commits)})
    if BODY.is_dir():
        for d in sorted(BODY.iterdir()):
            if not d.is_dir() or d.name.startswith("__") or d.name in skills or d.name in excluded:
                continue
            if _is_junction(d):          # 环境技能联接（公司包物理正本），不要求投影
                continue
            unregistered.append(d.name)
    return {
        "drift": drift, "missing": missing, "unregistered": unregistered,
        "skills": len(skills), "manifest": str(MANIFEST),
    }


def _selftest() -> int:
    checks = []
    data = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.is_file() else {}
    checks.append(("manifest-parse", bool(data.get("skills"))))
    checks.append(("copy-dirs", all((COPY / n).is_dir() for n in (data.get("skills") or {}))))
    ok_commits = True
    for n, meta in (data.get("skills") or {}).items():
        src = str(meta.get("source_commit") or "")
        rc, _ = _git("cat-file", "-e", f"{src}^{{commit}}")
        ok_commits = ok_commits and rc == 0
    checks.append(("source-commits", ok_commits))
    for name, ok in checks:
        print(f"{'PASS' if ok else 'FAIL'}  {name}")
    print(f"SELFTEST {sum(1 for _, ok in checks if ok)}/{len(checks)}")
    return 0 if all(ok for _, ok in checks) else 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="projection_check", description="本体→手艺包副本投影漂移检查")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--strict", action="store_true", help="漂移/缺副本/未登记即 exit 1")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return _selftest()
    res = check()
    bad = bool(res.get("error") or res["drift"] or res["missing"] or res["unregistered"])
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 1 if (a.strict and bad) else 0
    print("投影漂移检查（WARN 模式；source_commit 后本体该技能有提交即提示）")
    if res.get("error"):
        print(f"  RED  {res['error']}")
    for item in res["drift"]:
        cnt = item.get("count", len(item["commits"]))
        print(f"  DRIFT  {item['skill']}  source={item['source'] or '?'} 后 {cnt} 个本体提交")
        for c in item["commits"][:5]:
            print(f"           {c}")
        if cnt > 5:
            print(f"           … 另 {cnt - 5} 个")
    for n in res["missing"]:
        print(f"  MISSING  副本目录不存在：{n}")
    for n in res["unregistered"]:
        print(f"  WARN     本体技能未登记：{n}")
    if not bad:
        print(f"  结论：无漂移（{res.get('skills', 0)} 技能副本与本体已对齐）")
    else:
        print(f"  结论：{len(res['drift'])} 项漂移 / {len(res['missing'])} 项缺副本 / "
              f"{len(res['unregistered'])} 项未登记（--strict 红）")
    return 1 if (a.strict and bad) else 0


if __name__ == "__main__":
    sys.exit(main())
