# -*- coding: utf-8 -*-
"""repo_boundary_check.py - Git 索引仓库边界机检（2026-12-09 立）

背景：业务资产已复制到 total-case-library 并从本仓索引脱跟踪，但原位文件仍需保留。
本检查只读 Git 索引，防止后续把业务目录、根目录业务表格或执行产物重新加入跟踪。

用法：
  python repo_boundary_check.py
  python repo_boundary_check.py --check
  python repo_boundary_check.py --json
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parents[2]
BLOCKED_PREFIXES = (
    "用例目录/",
    "需求目录/",
    "计时/",
    "_exec_artifacts/",
)
BLOCKED_ROOT_FILES = {
    "外部参考价_AI测试流程执行统计表.xlsx",
    "平台价格_AI测试流程复盘.xlsx",
}


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "-C", str(PACK), *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )


def _is_blocked(path: str) -> bool:
    normalized = path.replace("\\", "/")
    return normalized in BLOCKED_ROOT_FILES or normalized.startswith(BLOCKED_PREFIXES)


def inspect() -> dict:
    try:
        inside = _git("rev-parse", "--is-inside-work-tree")
    except Exception as exc:  # noqa: BLE001
        return {"status": "red", "issues": [f"git 调用失败：{type(exc).__name__}: {exc}"]}

    if inside.returncode != 0 or inside.stdout.strip() != "true":
        return {
            "status": "skip",
            "root": str(PACK),
            "message": "非 Git 工作区，跳过索引边界检查",
        }

    listed = _git("ls-files", "-z", "--")
    if listed.returncode != 0:
        detail = (listed.stderr or listed.stdout or "未知错误").strip()
        return {"status": "red", "root": str(PACK), "issues": [f"git ls-files 失败：{detail[:200]}"]}

    tracked = [p for p in listed.stdout.split("\0") if p]
    violations = sorted(p for p in tracked if _is_blocked(p))
    return {
        "status": "red" if violations else "ok",
        "root": str(PACK),
        "tracked": len(tracked),
        "blocked_prefixes": list(BLOCKED_PREFIXES),
        "blocked_root_files": sorted(BLOCKED_ROOT_FILES),
        "violations": violations,
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="repo_boundary_check", description="Git 索引仓库边界机检")
    ap.add_argument("--check", action="store_true", help="有越界文件时 exit 1")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)

    result = inspect()
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        status = result["status"].upper()
        print(f"仓库边界 {status}  {result.get('root', PACK)}")
        if result["status"] == "skip":
            print(f"  {result['message']}")
        else:
            print(f"  已跟踪 {result.get('tracked', 0)} 个文件；越界 {len(result.get('violations', []))} 个")
            for path in result.get("violations", []):
                print(f"  RED  {path}")
            for issue in result.get("issues", []):
                print(f"  RED  {issue}")
            if result["status"] == "ok":
                print("  结论：业务资产与执行产物未进入 Git 索引")

    if result["status"] == "red" and args.check:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
