# -*- coding: utf-8 -*-
"""verify_copies.py — 三份副本按「角色」比对，避免 155 vs 8,924 式误红（P1-1 / 方案工作流 E）

角色决定比较集，不是所有副本都能逐文件比：

| 角色 | 位置 | 允许的操作 | 比较对象 |
|---|---|---|---|
| 正本（git） | <workspace>\\agentqa_test | 一切写操作 | — |
| 分发包快照 | <workspace>\\projects\\Zcode_agent\\agentqa_test（若存在） | 只由 pack_for_colleague 产生 | pack 清单，**不是**全量正本 |
| 冷备份 | D:\\tester\\20261203_0856（若存在） | 只读 | 自身 manifest |

规则：
- 同角色才逐文件比；不同角色输出「不可比（角色不同）」，**不误红**；
- `--strict` 只对同角色不一致 exit 1；
- 默认只做只读统计（文件数/体积/指纹），不写盘。

用法：
  python verify_copies.py
  python verify_copies.py --strict
  python verify_copies.py --json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agent_paths  # noqa: E402

ROLES = [
    {"role": "正本", "key": "canonical", "path": agent_paths.workspace_root() / "agentqa_test", "compare": "tracked"},
    {"role": "分发包快照", "key": "pack", "path": agent_paths.workspace_root() / "projects" / "Zcode_agent" / "agentqa_test", "compare": "manifest", "status": "已退役（2026-12-08：路径不存在，部署验证改走 git clone）"},
    {"role": "冷备份", "key": "cold", "path": Path("D:/tester/20261203_0856"), "compare": "self", "status": "已退役（2026-12-08：路径不存在，回退基线改走 git tag）"},
]


def _stat_tree(p: Path) -> dict:
    files = [f for f in p.rglob("*") if f.is_file()]
    size = 0
    recent = 0
    cutoff = time.time() - 24 * 3600
    for f in files:
        try:
            st = f.stat()
        except OSError:
            continue          # 枚举与 stat 之间文件消失（下载中的 .crdownload 等），跳过不炸
        size += st.st_size
        if st.st_mtime > cutoff:
            recent += 1
    return {"files": len(files), "bytes": size, "mb": round(size / 1048576, 1), "recent24h": recent}


def _fingerprint(p: Path, limit: int = 500) -> str:
    """相对路径+大小+mtime 的稳定指纹（抽样上限 500 个文件，避免几十万文件拖死）。"""
    h = hashlib.sha1()
    files = sorted((f for f in p.rglob("*") if f.is_file()), key=lambda x: str(x))[:limit]
    for f in files:
        try:
            st = f.stat()
        except OSError:
            continue
        rel = str(f.relative_to(p)).replace("\\", "/")
        h.update(f"{rel}:{st.st_size}:{int(st.st_mtime)};".encode())
    return h.hexdigest()[:16]


def _tracked_files(repo: Path) -> set[str]:
    """正本用 git 跟踪清单当比较集（工作区里未跟踪的产物不参与）。"""
    import subprocess
    try:
        out = subprocess.run(["git", "-C", str(repo), "ls-files"],
                             capture_output=True, text=True, timeout=60).stdout
        return {ln.strip().replace("/", "\\") for ln in out.splitlines() if ln.strip()}
    except Exception:
        return set()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="verify_copies", description="按角色比对三份副本")
    ap.add_argument("--strict", action="store_true", help="同角色不一致时 exit 1")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)

    rows, problems = [], []
    for r in ROLES:
        p: Path = r["path"]
        exists = p.is_dir()
        info = _stat_tree(p) if exists else {"files": 0, "bytes": 0, "mb": 0}
        rows.append({
            "角色": r["role"], "路径": str(p), "存在": exists, "状态": r.get("status", "在用"),
            "文件数": info["files"], "体积MB": info["mb"], "近24h变更": info.get("recent24h", 0),
            "指纹": _fingerprint(p) if exists else None,
            "比较集": {"tracked": "git 跟踪清单", "manifest": "pack 清单", "self": "自身 manifest"}[r["compare"]],
        })

    by_role = {r["角色"]: r for r in rows}
    # 1) 正本 vs 分发包快照：角色不同 → 不可比
    pack = by_role["分发包快照"]
    if pack["存在"]:
        canonical = by_role["正本"]
        if pack["文件数"] > canonical["文件数"]:
            problems.append("分发包快照文件数 > 正本，疑似打包时误带入公司资产")
        verdict_pack = "不可比（角色不同：快照只应等于 pack 清单，不等于正本）"
    else:
        verdict_pack = "已退役（2026-12-08 体检：路径不存在；部署验证改走 git clone，别拿旧快照冒充）"

    # 2) 冷备份：角色不同 → 只报自身统计
    cold = by_role["冷备份"]
    if not cold["存在"]:
        verdict_cold = "已退役（2026-12-08 体检：路径不存在；回退基线改走 git tag）"
    elif cold.get("近24h变更", 0) > 0:
        verdict_cold = (f"不可比 · **且已不是只读快照**：近 24h 有 {cold['近24h变更']} 个文件被改写/新增，"
                        "不能当回退基线（要么冻结，要么改角色为'工作副本'）")
    else:
        verdict_cold = "不可比（冷备份只读，比较对象是它自己的 manifest）"

    if a.json:
        print(json.dumps({"copies": rows, "verdicts": [verdict_pack, verdict_cold], "problems": problems},
                         ensure_ascii=False, indent=2))
        return 1 if (problems and a.strict) else 0

    print("副本角色清单")
    print(f"{'角色':10} {'存在':4} {'文件数':>8} {'体积MB':>9} {'近24h':>6}  路径")
    for r in rows:
        print(f"{r['角色']:10} {'有' if r['存在'] else '无':4} {r['文件数']:8d} {r['体积MB']:9.1f} "
              f"{r.get('近24h变更', 0):6d}  {r['路径']}")
    print("\n判定")
    print(f"  正本 vs 分发包快照：{verdict_pack}")
    print(f"  正本 vs 冷备份    ：{verdict_cold}")
    for p in problems:
        print(f"  RED  {p}")
    if not problems:
        print("  结论：无可判定的同角色差异（无 clone / 无 pack 清单时不误红）")
    return 1 if (problems and a.strict) else 0


if __name__ == "__main__":
    sys.exit(main())
