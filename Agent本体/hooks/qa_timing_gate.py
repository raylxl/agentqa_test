# -*- coding: utf-8 -*-
"""PreToolUse：答疑计时门（2026-12-14 立）。

目的：堵住“答疑/清单维护做了活但没 begin qa”的漏记。
规则：编辑《待产品确认清单》前，本回合必须已经有一个打开的 qa 段（qa_start 且未 qa_end）。
     否则 deny，提示先 begin；如确属非答疑改动（改名/格式），也先 begin 一个 qa 段再改。

边界：
- 只拦文件名含“待产品确认清单”且路径在 需求用例库\\需求文档\\ 下的 Write/Edit/ApplyPatch；
- 不拦理解说明、需求文档、用例文件；
- 拿不到 session/turn 信息时放行（宁可少拦，不误伤）；
- 只认本会话、本回合（ts >= 本会话最后一次 turn_in）的 qa 段，历史未收口段不算。
"""
import json
import sys
from datetime import datetime
from pathlib import Path

from activity_trace import sid_of
from _company_profile import config_path, load_company_profile

TS_FMT = "%Y-%m-%d %H:%M:%S+08:00"


def parse_ts(s):
    try:
        return datetime.strptime(str(s), TS_FMT)
    except Exception:
        return None


def activity_file():
    import os
    return Path(os.environ.get("AGENT_ACTIVITY_FILE")
                or (Path(__file__).resolve().parents[2].parent / ".zcode" / "agent_activity.jsonl"))


def timeline_dir():
    try:
        profile, _ = load_company_profile()
        base = config_path(profile, "用例文件")
        if base:
            return Path(base) / "计时"
    except Exception:
        pass
    return None


def last_turn_in(sid):
    """本会话最后一次 turn_in 的 ts（字符串可比较：同格式同时区）"""
    p = activity_file()
    if not sid or not p.exists():
        return None
    last = None
    try:
        with p.open("r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if '"turn_in"' not in line or sid not in line:
                    continue
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                if r.get("event") == "turn_in" and r.get("sid") == sid:
                    last = r.get("ts")
    except OSError:
        return None
    return last


def has_open_qa(sid, since_ts):
    """本会话自 since_ts 起是否有打开的 qa 段（按 (文件, round) 取最后一个 qa 事件）"""
    d = timeline_dir()
    if not d or not d.is_dir():
        return None  # 无时间线目录：无法判定，放行
    state = {}
    for f in sorted(d.glob("*_timeline.jsonl")):
        try:
            with f.open("r", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    if '"qa_' not in line or sid not in line:
                        continue
                    try:
                        r = json.loads(line)
                    except ValueError:
                        continue
                    if r.get("sid") != sid or r.get("phase") != "qa":
                        continue
                    ts = r.get("ts") or ""
                    if since_ts and ts < since_ts:
                        continue
                    ev = r.get("event") or ""
                    if ev not in ("qa_start", "qa_end"):
                        continue
                    key = (f.stem, r.get("round") or "")
                    state[key] = ev
        except OSError:
            continue
    return any(v == "qa_start" for v in state.values())


def main():
    try:
        raw = sys.stdin.buffer.read().decode("utf-8", errors="replace")
        data = json.loads(raw) if raw.strip() else {}
    except Exception:
        return
    fp = ((data.get("tool_input") or {}).get("file_path") or "").replace("/", "\\")
    if not fp:
        return
    name = Path(fp).name
    if "待产品确认清单" not in name:
        return
    if "\\需求用例库\\需求文档\\" not in fp:
        return
    sid = sid_of(data)
    since = last_turn_in(sid)
    if not sid or not since:
        return  # 无法判定，放行
    open_qa = has_open_qa(sid, since)
    if open_qa is None:
        return
    if open_qa:
        return
    reason = (
        "[答疑计时门] 编辑《待产品确认清单》前，本回合还没有 begin qa。\n"
        "先执行（round 写本批内容，如“第4批-Q2/Q9/Q7”）：\n"
        "  python -X utf8 Agent本体/tools/timeline_mark.py begin --id \"<需求名>\" --phase qa --round \"<第N批-...>\"\n"
        "处理完、发出答复前再 end：\n"
        "  python -X utf8 Agent本体/tools/timeline_mark.py end --id \"<需求名>\" --phase qa --round \"<第N批-...>\" --artifact \"<清单路径>\" --evidence \"<本批答复/修改记录>\"\n"
        "如确属非答疑改动（改名/格式/同步），也请先 begin 一个 qa 段（round 写“非答疑·<事由>”）再改，保证时间线有归属。"
    )
    try:
        sys.stdout.buffer.write(json.dumps({"decision": "deny", "reason": reason}, ensure_ascii=False).encode("utf-8"))
    except Exception:
        pass
    raise SystemExit(2)


if __name__ == "__main__":
    main()
