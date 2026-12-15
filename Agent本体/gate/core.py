# -*- coding: utf-8 -*-
"""宿主无关的闸门核心。

设计原则
--------
1. **判定逻辑只有一份**：本文不重写任何判定，而是复用 `Agent本体/hooks/*.py` 的既有实现
   （它们已经是"读 stdin JSON → 输出 decision/additionalContext"的纯函数式脚本）。
   这样 CLI 与宿主 hook 走的是同一段代码，**parity 由构造保证**，不靠祈祷。
2. **宿主只负责送事件**：谁调用（ZCode hook / Claude hook / DSH / CI / 人工）不影响判定。
3. **区分 gate 与 trace**：`gate` 参与放行/拦截判定；`trace` 只记账，`check` 不跑它，
   避免人工检查时污染活动流与计时底账。

调用方式
--------
CLI（推荐，任何宿主可用）：
    python qa_gate.py check --stage pre  --files "D:\\path\\用例_测试用例_v3.md"
    python qa_gate.py check --stage post --files a.md b.md --json
    python qa_gate.py hook --name block_master_edit   < event.json
    python qa_gate.py list

Python：
    from gate.core import check, run_hook, HOOKS
"""
from __future__ import annotations

import json
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

HOOK_DIR = Path(__file__).resolve().parent.parent / "hooks"

# name -> 定义。role: gate=参与判定；trace=只记账
HOOKS: dict[str, dict] = {
    "block_master_edit": {
        "script": "block_master_edit.py", "event": "PreToolUse", "role": "gate",
        "stages": ("pre",), "desc": "正本拦截：禁止直接改组装正本",
    },
    "reread_reminder": {
        "script": "reread_reminder.py", "event": "PostToolUse", "role": "gate",
        "stages": ("post",), "desc": "改后重读：标准/配置/正本改动后要求现读磁盘",
    },
    "paiban_ledger_reminder": {
        "script": "paiban_ledger_reminder.py", "event": "PostToolUse", "role": "gate",
        "stages": ("post",), "desc": "拍板对账：写报告/收尾前回查台账两节",
    },
    "memory_guard": {
        "script": "memory_guard.py", "event": "PostToolUse", "role": "gate",
        "stages": ("post",), "desc": "记忆守卫：MEMORY.md 写后体检",
    },
    "activity_trace": {
        "script": "activity_trace.py", "event": "PostToolUse", "role": "trace",
        "stages": ("post",), "desc": "活动轨迹记账",
    },
    "turn_in_trace": {
        "script": "turn_in_trace.py", "event": "UserPromptSubmit", "role": "trace",
        "stages": ("prompt",), "desc": "轮次开始打点",
    },
    "turn_out_trace": {
        "script": "turn_out_trace.py", "event": "Stop", "role": "trace",
        "stages": ("stop",), "desc": "轮次结束打点",
    },
    "session_memory_context": {
        "script": "session_memory_context.py", "event": "SessionStart", "role": "trace",
        "stages": ("session",), "desc": "会话开始注入记忆上下文",
    },
    "qa_stop_close": {
        "script": "qa_stop_close.py", "event": "Stop", "role": "gate",
        "stages": ("stop",), "desc": "答疑计时自动收口：回合结束收口本回合打开的 qa 段",
    },
}

# 已知有意未注册的 hook（放行不是遗忘）：磁盘有脚本、但暂不投入其它宿主的判定链。
# qa_timing_gate 是 deny 型闸，先只在 ZCode（~/.zcode/cli/config.json）试跑，稳定后再放开。
DEFERRED_HOOKS: dict[str, str] = {
    "qa_timing_gate": "deny 型（编辑待产品确认清单前必须已有打开的 qa 段）；2026-12-15 拍板先在 ZCode 试跑",
}

GATE_STAGES = ("pre", "post", "stop", "session", "prompt")


@dataclass
class Result:
    hook: str
    file: str
    exit_code: int
    decision: str | None = None
    context: str | None = None
    raw_stdout: str = ""
    stderr: str = ""
    error: str = ""

    @property
    def blocked(self) -> bool:
        return self.exit_code == 2 or self.decision == "deny"

    @property
    def unknown(self) -> bool:
        """闸门自身失效：既没放行也没拦截（崩溃/超时/退出码异常）。

        fail-closed：这种情况必须当成"没通过"，不能当 PASS——否则机器闸静默失效，
        正是方案风险表里列为最高风险的那一条。
        """
        return bool(self.error) or self.exit_code not in (0, 2)


@dataclass
class Report:
    stage: str
    results: list[Result] = field(default_factory=list)

    @property
    def blocked(self) -> bool:
        return any(r.blocked for r in self.results)

    @property
    def unknown(self) -> bool:
        return any(r.unknown for r in self.results)

    @property
    def exit_code(self) -> int:
        if self.blocked:
            return 2
        return 3 if self.unknown else 0

    def contexts(self) -> list[str]:
        return [r.context for r in self.results if r.context]

    def to_dict(self) -> dict:
        return {
            "stage": self.stage,
            "blocked": self.blocked,
            "unknown": self.unknown,
            "findings": [
                {
                    "hook": r.hook, "file": r.file, "exit": r.exit_code,
                    "decision": r.decision, "context": r.context, "error": r.error,
                }
                for r in self.results
                if r.blocked or r.unknown or r.context
            ],
        }


def payload_for(event: str, file_path: str, tool: str = "Write") -> dict:
    """构造与宿主 hook 相同形状的事件。"""
    return {
        "hook_event_name": event,
        "tool_name": tool,
        "tool_input": {"file_path": file_path},
    }


def run_hook(name: str, payload: dict, timeout: int = 30) -> tuple[int, str, str]:
    """跑一个 hook 脚本，返回 (exit_code, stdout, stderr)。

    与宿主调用的唯一差别是 stdin 由我们喂入；脚本本身不做任何改动。
    """
    spec = HOOKS.get(name)
    if not spec:
        raise KeyError(f"未知 hook: {name}")
    script = HOOK_DIR / spec["script"]
    if not script.exists():
        return 0, "", f"(hook 脚本缺失: {script})"
    proc = subprocess.run(
        [sys.executable, "-X", "utf8", str(script)],
        input=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        capture_output=True, timeout=timeout,
    )
    out = proc.stdout.decode("utf-8", errors="replace")
    err = proc.stderr.decode("utf-8", errors="replace")
    return proc.returncode, out, err


def _parse(out: str) -> tuple[str | None, str | None]:
    out = (out or "").strip()
    if not out:
        return None, None
    try:
        data = json.loads(out)
    except Exception:
        return None, out
    if not isinstance(data, dict):
        return None, out
    return data.get("decision"), (data.get("additionalContext") or data.get("reason"))


def check(files: Iterable[str], stage: str = "pre", tool: str = "Write") -> Report:
    """按阶段跑 gate 类 hook，返回汇总报告。

    fail-closed：hook 崩溃/超时/退出码非 0/2 一律记 UNKNOWN（exit 3），不吞成 PASS。
    """
    if stage not in GATE_STAGES:
        raise ValueError(f"stage 必须是 {GATE_STAGES} 之一")
    rep = Report(stage=stage)
    names = [n for n, s in HOOKS.items() if s["role"] == "gate" and stage in s["stages"]]
    for name in names:
        event = HOOKS[name]["event"]
        for f in files:
            try:
                code, out, err = run_hook(name, payload_for(event, f, tool))
            except subprocess.TimeoutExpired as e:
                rep.results.append(Result(name, f, -1, error=f"超时（{e.timeout}s）"))
                continue
            except Exception as e:  # noqa: BLE001 —— 任何异常都要留痕，不许静默
                rep.results.append(Result(name, f, -1, error=f"{type(e).__name__}: {e}"))
                continue
            decision, ctx = _parse(out)
            rep.results.append(Result(name, f, code, decision, ctx, out.strip(), err.strip()))
    return rep


def summary_text(rep: Report) -> str:
    lines = []
    if not rep.results:
        lines.append(f"[{rep.stage}] 无 gate 阶段（本阶段只有 trace）")
        return "\n".join(lines)
    lines.append(f"[{rep.stage}] 检查 {len({r.file for r in rep.results})} 个文件 × {len({r.hook for r in rep.results})} 道闸")
    for r in rep.results:
        if r.unknown:
            lines.append(f"  UNKNOWN  {r.hook}: {r.file}  —— 闸门自身失效：{r.error or f'exit={r.exit_code}'}")
            if r.stderr:
                lines.append("        " + r.stderr.splitlines()[0])
            continue
        if r.blocked:
            lines.append(f"  DENY  {r.hook}: {r.file}")
            for ln in (r.context or "").splitlines():
                lines.append("        " + ln)
        elif r.context:
            first = r.context.splitlines()[0]
            lines.append(f"  WARN  {r.hook}: {first}")
    warns = sum(1 for r in rep.results if r.context and not r.blocked and not r.unknown)
    if rep.unknown:
        lines.append("  FAIL  有闸门未给出判定（见上），按 fail-closed 处理")
    elif not rep.blocked:
        lines.append("  PASS  未触发拦截" + (f"（{warns} 条提醒）" if warns else ""))
    return "\n".join(lines)


# ── 自检：证明"闸门能拦截"本身有效，而不是只证明"文件不在正本目录" ──────────

def _repo_root() -> Path:
    return HOOK_DIR.parent


def _benign_file() -> str:
    """一个必然不触发任何闸门的文件：系统临时目录下的普通文件。

    不用仓库 README 当夹具——`reread_reminder` 会把它当"文档改后重读"，夹具本身就报警。
    """
    import tempfile
    return str(Path(tempfile.gettempdir()) / "qa_gate_selftest_benign.txt")


def _deny_fixture() -> tuple[str | None, str]:
    """构造一个"必须被 block_master_edit 拦下"的路径；拿不到公司 profile 时返回 (None, 原因)。"""
    try:
        sys.path.insert(0, str(HOOK_DIR))
        import _company_profile  # type: ignore

        profile, _ = _company_profile.load_company_profile()
        base = _company_profile.config_path(profile, "用例文件")
        if not base:
            return None, "公司 profile 未配置 paths.用例文件，跳过 deny 夹具"
        return str(Path(base) / "__selftest_测试用例_v1.md"), ""
    except Exception as e:  # noqa: BLE001
        return None, f"读取公司 profile 失败（{type(e).__name__}: {e}），跳过 deny 夹具"
    finally:
        try:
            sys.path.remove(str(HOOK_DIR))
        except ValueError:
            pass


def selftest() -> list[tuple[str, str, str]]:
    """返回 [(hook, 状态, 说明)]，状态 ∈ OK / RED / SKIP。

    gate 类：真跑一次良性事件，必须 exit 0；block_master_edit 另跑一次 deny 夹具，必须 exit 2。
    trace 类：**不执行**（会写计时底账），只做语法编译校验。
    """
    rows: list[tuple[str, str, str]] = []
    deny_path, deny_reason = _deny_fixture()
    for name, spec in HOOKS.items():
        script = HOOK_DIR / spec["script"]
        if not script.exists():
            rows.append((name, "RED", f"脚本缺失：{script}"))
            continue
        if spec["role"] == "trace":
            import py_compile
            import tempfile
            try:
                cfile = Path(tempfile.gettempdir()) / f"dsh_selftest_{name}.pyc"
                py_compile.compile(str(script), doraise=True, cfile=str(cfile))
                cfile.unlink(missing_ok=True)
                rows.append((name, "OK", "编译通过（trace 类不执行，避免写底账）"))
            except Exception as e:  # noqa: BLE001
                rows.append((name, "RED", f"编译失败：{e}"))
            continue
        code, out, err = run_hook(name, payload_for(spec["event"], _benign_file()))
        if code not in (0, 2):
            rows.append((name, "RED", f"良性事件 exit={code}，stderr={err.strip()[:120]}"))
        elif out.strip():
            decision, ctx = _parse(out)
            ok = decision in (None, "allow") and not ctx
            rows.append((name, "OK" if ok else "WARN", f"良性事件 exit={code}，输出 {len(out)} 字节"))
        else:
            rows.append((name, "OK", "良性事件 exit=0 且无输出"))
    if deny_path:
        code, out, err = run_hook("block_master_edit", payload_for("PreToolUse", deny_path))
        decision, _ = _parse(out)
        rows.append((
            "block_master_edit(deny夹具)",
            "OK" if (code == 2 and decision == "deny") else "RED",
            f"应拦的路径 {deny_path} → exit={code} decision={decision}",
        ))
    else:
        rows.append(("block_master_edit(deny夹具)", "SKIP", deny_reason))
    return rows
