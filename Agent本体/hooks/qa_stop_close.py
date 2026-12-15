# -*- coding: utf-8 -*-
"""Stop：答疑计时自动收口（2026-12-14 立）。

目的：回合结束时，把本回合 begin 了但忘了 end 的 qa 段自动收口——避免“起而无终”，
      并让每个答疑批次（=一个回合）各自成为一段，净耗时只算本回合执行、不含等待。

边界：
- 只收口本会话、本回合（qa_start.ts >= 本会话最后一次 turn_in）的打开 qa 段；
- 历史遗留的未收口段不动（由 status RED 暴露，人工 begin/miss 处置，防把无关工作算进去）；
- 不输出任何内容（Stop 钩子 stdout 会被宿主当成“继续”指令）；失败静默。
"""
import json
import os
import subprocess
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


def last_edited_md(sid, since_ts):
    p = activity_file()
    if not p.exists():
        return ""
    last = ""
    try:
        with p.open("r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if sid not in line or '"post"' not in line:
                    continue
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                if r.get("sid") != sid or r.get("event") != "post":
                    continue
                ts = r.get("ts") or ""
                if since_ts and ts < since_ts:
                    continue
                fp = str(r.get("fp") or "")
                if fp.lower().endswith(".md") and ("\\" in fp or "/" in fp):
                    last = fp
    except OSError:
        pass
    return last


def open_qa_segments(sid, since_ts):
    d = timeline_dir()
    if not d or not d.is_dir():
        return []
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
                    key = (f.name, r.get("round") or "")
                    state[key] = (ev, ts)
        except OSError:
            continue
    return [(name, rnd) for (name, rnd), (ev, _ts) in state.items() if ev == "qa_start"]


def main():
    try:
        raw = sys.stdin.buffer.read().decode("utf-8", errors="replace")
        data = json.loads(raw) if raw.strip() else {}
    except Exception:
        return
    sid = sid_of(data)
    since = last_turn_in(sid)
    if not sid or not since:
        return
    segs = open_qa_segments(sid, since)
    if not segs:
        return
    d = timeline_dir()
    tool = Path(__file__).resolve().parents[1] / "tools" / "timeline_mark.py"
    if not d or not tool.exists():
        return
    artifact = last_edited_md(sid, since) or "Stop钩子自动收口"
    for fname, rnd in segs:
        tid = fname[:-len("_timeline.jsonl")] if fname.endswith("_timeline.jsonl") else fname
        cmd = [sys.executable, str(tool), "end", "--id", tid, "--phase", "qa",
               "--artifact", artifact, "--evidence", "Stop钩子自动收口（回合结束，无显式 end）",
               "--dir", str(d), "--force-short"]
        if rnd:
            cmd += ["--round", rnd]
        try:
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
        except Exception:
            pass


if __name__ == "__main__":
    main()
