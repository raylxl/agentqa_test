# -*- coding: utf-8 -*-
"""闸门回归测试（无第三方依赖，直接 python 运行）。

覆盖三件事，对应 2026-12-03 的 fail-closed 改造：
1. 良性文件 → PASS，exit 0；
2. 应拦的正本路径 → DENY，exit 2；
3. **hook 崩溃 → UNKNOWN，exit 3**（旧实现会把崩溃吞成 PASS）。

跑法：python 公司包/tests/qa_gate_test.py
"""
from __future__ import annotations

import sys
import tempfile
from pathlib import Path

AGENT_ROOT = Path(__file__).resolve().parents[2] / "Agent本体"
sys.path.insert(0, str(AGENT_ROOT))

from gate import core  # noqa: E402


def _fake_hook_dir(crash: bool) -> Path:
    d = Path(tempfile.mkdtemp(prefix="qa_gate_test_"))
    script = d / "block_master_edit.py"
    if crash:
        script.write_text("raise SystemExit(1)\n", encoding="utf-8")
    else:
        script.write_text("import sys; sys.stdin.read(); raise SystemExit(0)\n", encoding="utf-8")
    return d


def _run_check(hook_dir: Path, stage: str, files: list[str]):
    old = core.HOOK_DIR
    core.HOOK_DIR = hook_dir
    try:
        return core.check(files, stage=stage)
    finally:
        core.HOOK_DIR = old


def main() -> int:
    fails = []

    # 1) 真 hook：良性文件不拦
    rep = core.check([str(Path(tempfile.gettempdir()) / "benign.txt")], stage="pre")
    if rep.exit_code != 0 or rep.blocked or rep.unknown:
        fails.append(f"良性文件应 PASS，实际 exit={rep.exit_code}")

    # 2) 真 hook：正本路径必拦（公司 profile 缺失时跳过，不误红）
    deny, reason = core._deny_fixture()
    if deny:
        rep = core.check([deny], stage="pre")
        if not rep.blocked or rep.exit_code != 2:
            fails.append(f"正本路径应 DENY exit=2，实际 exit={rep.exit_code}")
    else:
        print(f"SKIP  deny 夹具：{reason}")

    # 3) 假 hook：崩溃必须 UNKNOWN exit=3（fail-closed）
    rep = _run_check(_fake_hook_dir(crash=True), "pre", [str(Path(tempfile.gettempdir()) / "x.md")])
    if not rep.unknown or rep.exit_code != 3:
        fails.append(f"hook 崩溃应 UNKNOWN exit=3，实际 exit={rep.exit_code} unknown={rep.unknown}")

    # 4) 假 hook：正常放行仍是 PASS
    rep = _run_check(_fake_hook_dir(crash=False), "pre", [str(Path(tempfile.gettempdir()) / "x.md")])
    if rep.exit_code != 0:
        fails.append(f"正常 hook 应 exit=0，实际 {rep.exit_code}")

    # 5) 未知 stage 必须报错
    try:
        core.check(["x"], stage="nope")
        fails.append("未知 stage 未抛错")
    except ValueError:
        pass

    for f in fails:
        print("RED  " + f)
    print(f"\n{'FAIL' if fails else 'PASS'}  闸门回归：{5 - len(fails)}/5")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
