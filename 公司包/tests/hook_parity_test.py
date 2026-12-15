# -*- coding: utf-8 -*-
"""各道 hook 的"直连 vs 网关"逐字 parity（方案 A 的验收项 5）。

对每个 hook：
  直连 = python <hook 脚本>            （宿主 ZCode 的调用形态）
  网关 = python qa_gate.py hook --name <hook>
比较 (退出码, stdout)；trace 类写入被 `AGENT_ACTIVITY_FILE` 重定向到临时文件，
**不碰真实计时底账**。

跑法：python 公司包/tests/hook_parity_test.py
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

AGENT_ROOT = Path(__file__).resolve().parents[2] / "Agent本体"
HOOKS = AGENT_ROOT / "hooks"
GATE = AGENT_ROOT / "tools" / "qa_gate.py"

sys.path.insert(0, str(AGENT_ROOT))
from gate.core import HOOKS as REGISTRY  # noqa: E402

PAYLOADS = {
    "block_master_edit": {"hook_event_name": "PreToolUse", "tool_name": "Write",
                          "tool_input": {"file_path": str(Path(tempfile.gettempdir()) / "用例文件" / "demo_测试用例_v2.md")}},
    "reread_reminder": {"hook_event_name": "PostToolUse", "tool_name": "Write",
                        "tool_input": {"file_path": str(Path(tempfile.gettempdir()) / "公司包" / "标准体系" / "demo_标准.md")}},
    "paiban_ledger_reminder": {"hook_event_name": "PostToolUse", "tool_name": "Write",
                               "tool_input": {"file_path": str(Path(tempfile.gettempdir()) / "报告_v1.md")}},
    "memory_guard": {"hook_event_name": "PostToolUse", "tool_name": "Write",
                     "tool_input": {"file_path": str(Path(tempfile.gettempdir()) / "MEMORY.md")}},
    "activity_trace": {"hook_event_name": "PostToolUse", "tool_name": "Bash",
                       "tool_input": {"command": "echo parity"}, "session_id": "parity-test"},
    "turn_in_trace": {"hook_event_name": "UserPromptSubmit", "prompt": "parity 测试", "session_id": "parity-test"},
    "turn_out_trace": {"hook_event_name": "Stop", "session_id": "parity-test"},
    "session_memory_context": {"hook_event_name": "SessionStart", "session_id": "parity-test"},
    "qa_stop_close": {"hook_event_name": "Stop", "session_id": "parity-test"},
}


def _run(cmd: list[str], payload: dict, ledger: Path) -> tuple[int, bytes]:
    env = dict(os.environ, AGENT_ACTIVITY_FILE=str(ledger), PYTHONIOENCODING="utf-8")
    p = subprocess.run(cmd, input=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                       capture_output=True, env=env, timeout=120)
    return p.returncode, p.stdout


def main() -> int:
    fails = []
    for name, spec in REGISTRY.items():
        payload = PAYLOADS[name]
        script = HOOKS / spec["script"]
        with tempfile.TemporaryDirectory(prefix="parity_") as td:
            a = _run([sys.executable, "-X", "utf8", str(script)], payload, Path(td) / "ledger.jsonl")
            b = _run([sys.executable, "-X", "utf8", str(GATE), "hook", "--name", name], payload, Path(td) / "ledger2.jsonl")
        same = a == b
        detail = "一致" if same else f"直连 exit={a[0]} len={len(a[1])} / 网关 exit={b[0]} len={len(b[1])}"
        print(f"  {'OK ' if same else 'RED'}  {name:26} {detail}")
        if not same:
            fails.append(name)

    print(f"\n{'FAIL' if fails else 'PASS'}  hook parity：{len(REGISTRY) - len(fails)}/{len(REGISTRY)} 逐字一致")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
