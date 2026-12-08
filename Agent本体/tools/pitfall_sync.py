# -*- coding: utf-8 -*-
"""pitfall_sync.py — 执行坑库「运行时正本 → git 受控镜像」同步闸门（2026-12-08 立）

背景：标准声明正本 = <workspace>/jt_chrome/执行坑库_v1.md（运行时逐条追加），
但 jt_chrome 不是 git 仓库；公司包/jt_exec/执行坑库_v1.md 是入 git 的受控镜像。
2026-12-08 体检发现两者分叉：正本 201 条（到 G145），镜像 94 条（停在 12-02），
远端推的是过期镜像。本工具把「两份必须内容一致（行尾归一 CRLF→LF）」变成机器闸，
杜绝再次漂移；行尾归一避免 Windows 工作副本 CRLF 与 git blob LF 的假漂移。

用法：
  python pitfall_sync.py --check     # 自检用；不一致 exit 1
  python pitfall_sync.py --sync      # 正本覆盖镜像并校验（只增内容由正本纪律保证）
  python pitfall_sync.py --json      # 机器可读
  python pitfall_sync.py --selftest  # 临时目录自测判定逻辑

边界：只读 --check 不改文件；--sync 只写镜像，永不改写正本。
工作区无 jt_chrome（同事克隆位）时 --check 报 WARN 并 exit 0，镜像可独立使用。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import tempfile
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
PACK = TOOLS.parents[1]
sys.path.insert(0, str(TOOLS))
from agent_paths import workspace_root  # noqa: E402

CANON = workspace_root() / "jt_chrome" / "执行坑库_v1.md"
MIRROR = PACK / "公司包" / "jt_exec" / "执行坑库_v1.md"


def _sha(p: Path) -> str:
    """行尾归一后取 SHA-256：CRLF/LF 差异不算漂移（git autocrlf 跨机器场景）。"""
    return hashlib.sha256(p.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def inspect(canon: Path = CANON, mirror: Path = MIRROR) -> dict:
    row = {
        "正本": str(canon),
        "镜像": str(mirror),
        "正本存在": canon.is_file(),
        "镜像存在": mirror.is_file(),
        "结论": "OK",
    }
    if not row["正本存在"]:
        row["结论"] = "WARN: 本机无运行时正本，跳过比对（镜像独立可用）"
        return row
    if not row["镜像存在"]:
        row["结论"] = "RED: 受控镜像缺失，先跑 --sync"
        return row
    row["正本字节"] = canon.stat().st_size
    row["镜像字节"] = mirror.stat().st_size
    row["正本sha256"] = _sha(canon)
    row["镜像sha256"] = _sha(mirror)
    if row["正本sha256"] != row["镜像sha256"]:
        row["结论"] = (f"RED: 坑库漂移（正本 {row['正本字节']}B / 镜像 {row['镜像字节']}B），"
                       f"先跑 python {TOOLS / 'pitfall_sync.py'} --sync")
    return row


def sync(canon: Path = CANON, mirror: Path = MIRROR) -> dict:
    if not canon.is_file():
        return {"结论": "RED: 运行时正本不存在，拒绝同步"}
    mirror.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(canon, mirror)
    return inspect(canon, mirror)


def selftest() -> int:
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        a, b = root / "正本.md", root / "镜像.md"
        a.write_text("坑\n", encoding="utf-8")
        b.write_text("坑\n", encoding="utf-8")
        ok = inspect(a, b)["结论"]
        b.write_text("坑\n新条目\n", encoding="utf-8")
        bad = inspect(a, b)["结论"]
        synced = sync(a, b)["结论"]
        good = ok == "OK" and bad.startswith("RED") and synced == "OK"
        print(f"selftest: 一致={ok} / 漂移={bad[:12]} / 同步后={synced} -> {'PASS' if good else 'FAIL'}")
        return 0 if good else 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="pitfall_sync", description="执行坑库正本/受控镜像同步闸门")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--check", action="store_true")
    g.add_argument("--sync", action="store_true")
    g.add_argument("--json", action="store_true")
    g.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    row = sync() if a.sync else inspect()
    if a.json:
        print(json.dumps(row, ensure_ascii=False, indent=2))
    else:
        for k, v in row.items():
            print(f"{k}: {v}")
    return 1 if str(row["结论"]).startswith("RED") else 0


if __name__ == "__main__":
    sys.exit(main())
