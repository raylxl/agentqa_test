# -*- coding: utf-8 -*-
r"""timeline_mark.py — 阶段计时打点与时间线汇总（计时与时间线规范 v1.12，2026-11-25 立；含 v1.9 active_ms／v1.10 打点闸 A·C／v1.11 漏记映射与自动收口口径／v1.12 并集合计与子代理归属）

每个步骤都计时：技能开工第一步 begin、收工最后一步 end；净耗时由工具按底账自动算，禁手填、禁事后补造。

用法：
  python timeline_mark.py begin  --id <册名> --phase <阶段码> [--round <轮次/回合标签>] [--run-id <账本run_id>]
                                  [--actor <技能名>] [--note …]
  python timeline_mark.py end    --id <册名> --phase <阶段码> --artifact <产出物绝对路径> --evidence <证据定位>
                                  [--round …] [--run-id …] [--actor …] [--note …] [--children-file <file>]
      关闭该阶段进行中的段，自动算净耗时并打印 ⏱ 播报行（原样转述给用户），同时重出 {册名}_timeline.md
      --children-file：每行 {"sid","title","round","role","ts"}，显式登记子会话（不受子代理包装区间过滤，按 id 取会话区间并入净耗时）
  python timeline_mark.py miss   --id <册名> --phase <码,码…> --reason <原因>
      漏记 / 生效前已完成的阶段如实申报 unknown（禁补造耗时）
  python timeline_mark.py status --id <册名> [--upto <阶段码>]
      各阶段状态：起而无终、必经段缺计时也未申报 → exit 1（验门用）
  python timeline_mark.py report --id <册名> [--force]   重出 {册名}_timeline.md 并打印汇总
  python timeline_mark.py compare --id <册名> --base <基线轮标签> --after <优化后轮标签>
                                  [--base-id <id> --after-id <id>] [--tcs-base N] [--tcs-after M] [--target 30]
      生成侧前后对比（规范第十六）：按 round 标签分组出「基线→优化后＋降幅」，前缀匹配（基线·第1问 归入 基线 轮），禁手填、禁跨轮累加
      --base-id/--after-id：两条时间线分别加载（跨册名对比），合计按段区间并集去重
  python timeline_mark.py phases                        阶段码表
  python timeline_mark.py --selftest                   内置自测

净耗时（net）取数三路（只认本会话，并行会话不串）：
  ① 主会话回合区间：activity 底账 turn_in/turn_out（hooks\turn_in_trace.py、turn_out_trace.py；须重开会话生效）
  ② 子代理运行区间：~/.zcode/cli/agents/<会话>/agent_*/metadata.json 的 createdAt~completedAt
     （钩子在子代理内不触发，2026-11-25 探针实证，故取此处）
  ③ 工具调用时刻：activity 底账 post 行按相邻间隔≤180 秒聚簇（①生效前的兜底）
  三路取并集裁到本段 [begin, end]，再扣除本段内嵌套的其他阶段段；全无底账（宿主无钩子）→ 按墙钟计并标 wall。
执行轮（run）按拍板⑤以起止墙钟计（wall），agent 净操作另记 agent_ms。

落位：{paths.用例文件}\计时\{册名}_timeline.jsonl（只追加）＋ {册名}_timeline.md（派生视图）；
      无公司配置/路径不可达 → <workspace>\计时；--dir 或环境变量 TIMELINE_DIR 可覆盖。
"""
import argparse
import hashlib
import io
import json
import os
import re
import sqlite3
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

BJ = timezone(timedelta(hours=8))
TS_FMT = "%Y-%m-%d %H:%M:%S+08:00"
EFFECTIVE = "2026-11-25 12:00:00+08:00"      # v1.2 生效时刻：此后推进的段必须计时或申报
GAP_S = 180                                 # 工具时刻聚簇阈值（秒）
SNAP_S = 900                                # begin 起点回吸到本回合开始的上限（秒）
SUF = "_timeline"
TURN = ("turn_in", "turn_out")
PACK_ROOT = Path(__file__).resolve().parents[2]            # tools → Agent本体 → 包根
_NOW = None                                                # 自测注入时钟用

# (阶段码, 所属段, 名称, 常规必经)——顺序＝流水线先后；必经段在 --upto 之前须"已计时或已申报"
PHASES = [
    ("lanhu", "⓪前", "蓝湖采集", False),
    ("locate", "⓪", "需求熟悉·定位", True),
    ("qa", "①", "答疑", True),
    ("generate", "②", "用例生成", True),
    ("challenge", "③", "用例复核（质疑）", True),
    ("deliver", "④", "三格式交付", True),
    ("prep", "⑤", "执行准备", True),
    ("specgate", "⑤", "规格保真门", False),
    ("run", "⑤", "执行轮", False),
    ("exreview", "⑤", "执行判定质疑", False),
    ("feedback", "⑥", "反馈闭环", False),
    ("qc", "⑦", "独立质检", False),
    ("compare", "—", "外部用例对比", False),
    ("archive", "—", "归档", False),
]
PINDEX = {p[0]: i for i, p in enumerate(PHASES)}
PNAME = {p[0]: p[2] for p in PHASES}
PSEG = {p[0]: p[1] for p in PHASES}
PREQ = {p[0]: p[3] for p in PHASES}
# 技能 → 阶段（漏记探测用：本会话调过技能却没有任何对应阶段的段＝疑似漏记）
# v1.11（2026-12-11）：改多值——一技能可开多阶段段；补 pipeline/orchestrator；challenger 兼 deliver；
#                        executor 兼 prep/run；requirement-qa-loop 兼 locate/qa（原 qa 特判并入映射）
SKILL_PHASE = {"lanhu-req-extract": ("lanhu",), "requirement-qa-loop": ("locate", "qa"),
               "usecase-generator": ("generate",), "usecase-spec-gate": ("specgate",),
               "usecase-challenger": ("challenge", "deliver"), "usecase-pipeline": ("deliver",),
               "usecase-executor": ("prep", "run"), "usecase-execution-challenger": ("exreview",),
               "usecase-feedback-loop": ("feedback",), "usecase-defect-challenger": ("feedback",),
               "usecase-qc": ("qc",), "usecase-external-compare": ("compare",),
               "usecase-orchestrator": ("locate", "qa", "generate")}
# 阶段 → 允许的技能集合（end --actor 校验；archive 无映射＝任何具名 actor 都会告警）
PHASE_ACTORS = {}
for _sk, _phs in SKILL_PHASE.items():
    for _p in _phs:
        PHASE_ACTORS.setdefault(_p, set()).add(_sk)


# ───────── 时间 ─────────
def now_dt():
    return _NOW or datetime.now(BJ).replace(microsecond=0)


def fmt_dt(d):
    return d.strftime(TS_FMT)


def parse_ts(s):
    try:
        return datetime.strptime(str(s), TS_FMT).replace(tzinfo=BJ)
    except (TypeError, ValueError):
        return None


def parse_utc(s):
    if not isinstance(s, str):
        return None
    try:
        return datetime.strptime(s[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).astimezone(BJ)
    except ValueError:
        return None


def fmt_dur(ms):
    s = max(0, int((ms or 0) // 1000))
    h, m = s // 3600, s % 3600 // 60
    if h:
        return f"{h}小时{m}分{s % 60}秒"
    if m:
        return f"{m}分{s % 60}秒"
    return f"{s}秒"


# ───────── 会话与底账 ─────────
def session_id():
    return (os.environ.get("ZCODE_SESSION_ID") or os.environ.get("CLAUDE_SESSION_ID")
            or os.environ.get("OPENCODE_SESSION_ID") or "").strip()


def sid16(s=None):
    return (session_id() if s is None else str(s or ""))[:16] or None


def activity_files():
    env = os.environ.get("TIMELINE_ACTIVITY")
    base = Path(env) if env else PACK_ROOT.parent / ".zcode" / "agent_activity.jsonl"
    if base.is_dir():
        base = base / "agent_activity.jsonl"
    return [base] + sorted(base.parent.glob(base.name + ".rotated_*"))


def _activity_rows(sid, t_from, t_to, want):
    """本会话在 [t_from, t_to] 的底账行；want="span"→[(t,event)]，want="skill"→[(t,skill名)]"""
    out = []
    if not sid:
        return out
    for f in activity_files():
        try:
            with io.open(str(f), encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    if sid not in line:
                        continue
                    try:
                        r = json.loads(line)
                    except ValueError:
                        continue
                    if r.get("sid") != sid:
                        continue
                    t = parse_ts(r.get("ts"))
                    if t is None or t < t_from or t > t_to:
                        continue
                    if want == "skill":
                        if r.get("tool") == "Skill" and r.get("skill"):
                            out.append((t, str(r["skill"])))
                    else:
                        out.append((t, str(r.get("event") or "post")))
        except OSError:
            continue
    # 按时间稳定排序，同一秒内保持落盘先后（上一回合 turn_out 与下一回合 turn_in 同秒时，落盘序才是真实先后）
    out.sort(key=lambda x: x[0])
    return out


def turn_spans(rows):
    """回合区间：turn_in 开、turn_out 合。没有 turn_in 的续跑回合只在期间有工具行时才从上一标记点起算（否则丢弃，
    防去重失配的孤立 turn_out 造伪回合）；上一回合没等到 turn_out（被打断）就收到新输入 → 只算到它最后一次工具时刻。
    返回 (区间, 进行中回合起点, 上一标记点)"""
    spans, open_t, last_mark, last_post, saw_post = [], None, None, None, False
    for t, ev in rows:
        if ev == "turn_in":
            if open_t is not None:
                spans.append((open_t, last_post if last_post and open_t < last_post <= t else open_t))
            open_t, last_mark, saw_post = t, t, False
        elif ev == "turn_out":
            start = open_t if open_t is not None else (last_mark if saw_post else None)
            if start is not None and t >= start:
                spans.append((start, t))
            open_t, last_mark, saw_post = None, t, False
        else:
            last_post = t
            saw_post = True
    return spans, open_t, last_mark


def clusters(rows, gap=GAP_S):
    """工具时刻聚簇：相邻间隔≤gap 秒归同一段（无钩子回合记录时的兜底）。
    底账秒级分辨率、每个点代表一次工具调用结束，故每簇止点按 +1 秒计（孤立一点也至少 1 秒）"""
    out, cur, last = [], None, None
    for t, ev in rows:
        if ev in TURN:
            continue
        if cur is not None and (t - last).total_seconds() <= gap:
            cur = (cur[0], t + timedelta(seconds=1))
        else:
            if cur:
                out.append(cur)
            cur = (t, t + timedelta(seconds=1))
        last = t
    if cur:
        out.append(cur)
    return out


def opencode_spans(full_sid=None, sid_exact=None):
    """OpenCode 子会话区间：<数据目录>/opencode.db 的 session_v2（时间戳为 epoch ms）
    parent_id=本会话（默认）；给 sid_exact 则按会话 id 精确取（--children-file 显式登记用）"""
    db = Path(os.environ.get("OPENCODE_DB") or
              (Path.home() / ".local" / "share" / "opencode" / "opencode.db"))
    if not db.is_file() or not (full_sid or sid_exact):
        return []
    out = []
    try:
        con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
        try:
            rows = con.execute(
                "select time_created, time_updated from session_v2 where id = ?" if sid_exact else
                "select time_created, time_updated from session_v2 where parent_id = ?",
                (sid_exact or full_sid,))
            for c, u in rows:
                if not (c and u and u > c):
                    continue
                s = datetime.fromtimestamp(c / 1000, BJ).replace(microsecond=0)
                e = datetime.fromtimestamp(u / 1000, BJ).replace(microsecond=0)
                if e > s:
                    out.append((s, e))
        finally:
            con.close()
    except Exception:
        pass  # 宿主导出结构缺失/权限不足：不补子代理区间，照常计时
    return out


def subagent_spans(full_sid, t_to):
    """子代理运行区间（宿主为每个子代理留的元数据：createdAt~completedAt，UTC；OpenCode 走 session_v2）"""
    out = opencode_spans(full_sid)
    if not full_sid:
        return out
    home = os.environ.get("ZCODE_HOME") or (Path.home() / ".zcode")
    try:
        metas = sorted((Path(home) / "cli" / "agents" / full_sid).glob("agent_*/metadata.json"))
    except OSError:
        return out
    for m in metas:
        try:
            j = json.loads(m.read_text(encoding="utf-8"))
            st = m.stat()
        except Exception:
            continue
        if j.get("parentSessionId") not in (None, "", full_sid):
            continue
        s = parse_utc(j.get("createdAt"))
        if s is None:
            s = datetime.fromtimestamp(getattr(st, "st_birthtime", st.st_ctime), BJ).replace(microsecond=0)
        e = parse_utc(j.get("completedAt"))
        if e is None:
            running = j.get("status") in (None, "", "running", "pending", "working")
            e = t_to if running else datetime.fromtimestamp(st.st_mtime, BJ).replace(microsecond=0)
        if e > s:
            out.append((s, e))
    return out


def evidence_spans(sids, t0, t1, children=()):
    """sids＝{sid16: 完整会话id}；returns (证据区间列表, 取数来源集合)。来源只记与 [t0,t1] 有交集的证据

    回合证据回看 SNAP_S 秒：回合起点常早于段起点（一个回合里连做几段，或段开在回合中途），
    只按 [t0,t1] 取行会取不到 turn_in，长命令就会被退化成"工具时刻聚簇"少算（2026-12-10 修）。
    children＝--children-file 显式登记的子会话 id：不受"创建早于 t0−60s 丢弃"限制，活动底账同样三路取。
    """
    spans, src = [], set()
    back = t0 - timedelta(seconds=SNAP_S)
    hit = lambda iv: [x for x in iv if x[1] > t0 and x[0] < t1]

    def add(s, sub, keep_early=False):
        nonlocal spans, src
        rows = _activity_rows(s, back, t1, "span")
        sp, open_t, _ = turn_spans(rows)
        if open_t is not None:
            sp = sp + [(open_t, t1)]
        cl = clusters([(t, ev) for t, ev in rows if t >= t0])
        if not keep_early:          # 显式子会话豁免；宿主宽区间（线代理包装）早于段起点的不再铺满整段
            sub = [x for x in sub if x[0] >= t0 - timedelta(seconds=60)]
        for name, iv in (("回合起止", sp), ("工具时刻", cl), ("子代理", sub)):
            if hit(iv):
                src.add(name)
                spans += hit(iv)

    for s, full in sorted(sids.items()):
        add(s, subagent_spans(full or s, t1))
    for csid in children:
        add(csid[:16], opencode_spans(sid_exact=csid) if csid.startswith("ses_") else [], keep_early=True)
    return spans, src


def union_ms(spans, t0, t1):
    """区间并集裁到 [t0,t1] 后的毫秒数"""
    iv = sorted((max(s, t0), min(e, t1)) for s, e in spans if s is not None and e is not None and e > t0 and s < t1)
    total, cur = timedelta(), None
    for s, e in iv:
        if cur and s <= cur[1]:
            cur = (cur[0], max(cur[1], e))
        else:
            if cur:
                total += cur[1] - cur[0]
            cur = (s, e)
    if cur:
        total += cur[1] - cur[0]
    return int(total.total_seconds() * 1000)


def union_totals(items):
    """items=[(t0,t1,ms)] → (合计 ms, overlap_ms)：合计＝逐段净耗时−重叠（宁小勿大）；
    重叠＝有净耗时各段区间时长之和−并集（net 不计的段不产生重复操作时间，不参与重叠）"""
    raw = sum(int(m or 0) for _a, _b, m in items)
    sp = [(a, b) for a, b, m in items if m and a and b and b > a]
    if not sp:
        return raw, 0
    span_sum = int(sum((b - a).total_seconds() for a, b in sp) * 1000)
    u = union_ms(sp, min(a for a, _b in sp), max(b for _a, b in sp))
    ov = min(raw, max(0, span_sum - u))
    return raw - ov, ov


# ───────── 落位 ─────────
def company_cfg():
    # 2026-12-02：统一走 agent_paths（AGENT_COMPANY_CONFIG → 包根/公司包 → workspace/.zcode → glob）
    try:
        import agent_paths
        return agent_paths.config()
    except Exception:
        pass
    cands = [PACK_ROOT / "公司包" / "agent-company.json"] + sorted(PACK_ROOT.glob("*/agent-company.json"))
    for f in cands:
        try:
            if f.is_file():
                return json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
    return {}


def timeline_dir(override=None):
    p = override or os.environ.get("TIMELINE_DIR")
    if p:
        return Path(p)
    try:
        import agent_paths
        root = agent_paths.resolve("用例文件")
        if root.is_dir():
            return root / "计时"
    except Exception:
        pass
    cfg = company_cfg()
    base = (cfg.get("paths") or {}).get("用例文件")
    if base:
        alias = {str(k).replace("\\", "/"): v for k, v in (cfg.get("路径迁移别名") or {}).items()}
        root = Path(alias.get(str(base).replace("\\", "/"), base))
        if root.is_dir():
            return root / "计时"
    ws = os.environ.get("ZCODE_PROJECT_DIR") or os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
    return Path(ws) / "计时"


_BAD = re.compile(r'[\\/:*?"<>|\r\n\t]')


def fold_tail(s):
    """结尾 token 连续重复折叠为一次（如 …_二轮_二轮 → …_二轮）"""
    return re.sub(r"([_\-])([^_\-]+)(?:\1\2)+$", r"\1\2", str(s))


def norm_id(s):
    """归同名：去非法字符/空白，去尾部版本号（v3.3）与需求批次（11.30）——同一需求各阶段写法略异也落到同一份时间线"""
    s = re.sub(r"\s+", "", _BAD.sub("", str(s)))
    for _ in range(4):
        n = re.sub(r"(?<![A-Za-z])v\d+(?:\.\d+)*$", "", s)
        n = re.sub(r"\d{1,2}\.\d{1,2}$", "", n)
        n = re.sub(r"[_\-]+$", "", n)
        if n == s:
            break
        s = n
    return fold_tail(s)


def resolve_id(raw, tdir):
    """返回 (落盘 id, 提示语列表)：已有归同名的时间线则沿用其 id；新 id 折叠结尾重复 token"""
    stem = _BAD.sub("", str(raw)).strip()
    if not stem:
        raise SystemExit("[RED] --id 不能为空")
    hits = []
    if tdir.is_dir():
        hits = [p.name[:-len(SUF + ".jsonl")] for p in tdir.glob("*" + SUF + ".jsonl")
                if norm_id(p.name[:-len(SUF + ".jsonl")]) == norm_id(stem)]
    if stem in hits or not hits:
        return (stem if hits else fold_tail(stem)), []
    if len(hits) > 1:
        raise SystemExit("[RED] 有多份相近时间线，请沿用其中之一：`" + "`、`".join(hits) + "`")
    return hits[0], [f"已归并到既有时间线「{hits[0]}」（与「{stem}」视为同一需求）"]


def read_rows(path):
    rows = []
    try:
        with io.open(str(path), encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    r = json.loads(line)
                    if isinstance(r, dict):
                        rows.append(r)
                except ValueError:
                    pass
    except OSError:
        pass
    return rows


def append_row(path, row):
    """只追加；跨进程短锁防并行会话同册互踩（锁在临时目录，不污染数据目录；等不到锁也照写＝底账尽力而为）"""
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(row, ensure_ascii=False) + "\n"
    lock = Path(tempfile.gettempdir()) / ("timeline_" + hashlib.md5(str(path).encode("utf-8")).hexdigest() + ".lock")
    fd = None
    for _ in range(40):
        try:
            fd = os.open(str(lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except FileExistsError:
            try:
                if time.time() - os.path.getmtime(str(lock)) > 10:
                    os.unlink(str(lock))
                    continue
            except OSError:
                pass
            time.sleep(0.1)
    try:
        with io.open(str(path), "a", encoding="utf-8", newline="\n") as f:
            f.write(line)
    finally:
        if fd is not None:
            os.close(fd)
            try:
                os.unlink(str(lock))
            except OSError:
                pass


def segments(rows):
    """按时间序配对：closed＝已收口段，open＝起而无终，unknown＝未计时申报"""
    closed, opens, unknown = [], [], []
    for r in sorted(rows, key=lambda r: str(r.get("ts", ""))):
        ph = str(r.get("phase") or "")
        ev = str(r.get("event") or "")
        if ph not in PINDEX:
            continue
        if ev == ph + "_start":
            opens.append({"phase": ph, "t0": r["ts"], "t1": None, "row": r})
        elif ev == ph + "_end":
            host = next((s for s in opens if s["phase"] == ph), None)
            if host is None:                      # 终而无始：不认，交 timeline_check 判红
                continue
            host.update({"t1": r["ts"], "row_end": r})
            opens.remove(host)
            closed.append(host)
        elif r.get("duration_kind") == "unknown":
            unknown.append(r)
    return {"closed": closed, "open": opens, "unknown": unknown}


def base_row(rid, phase, actor):
    return {"timeline_id": rid, "phase": phase, "label": PNAME[phase], "ts": fmt_dt(now_dt()),
            "actor": actor or "", "sid": sid16(), "session": session_id()}


def tag_of(phase, rnd):
    return f"{PSEG[phase]}{PNAME[phase]}" + (f"·{rnd}" if rnd else "")


def close_row(rid, seg, now, kind, net, agent_ms, elapsed, src, artifact, evidence, note, extra, active=None):
    r0 = seg["row"]
    row = base_row(rid, seg["phase"], r0.get("actor"))
    row.update({"event": seg["phase"] + "_end", "duration_kind": kind,
                "net_ms": net if net else None, "agent_ms": agent_ms, "elapsed_ms": elapsed,
                "active_ms": active if active else None,
                "round": r0.get("round", ""), "run_id": r0.get("run_id", ""),
                "artifact": artifact, "evidence": evidence,
                "sources": "＋".join(sorted(src)) or "无底账", "note": note})
    row.update(extra)
    return row


def seg_sids(seg):
    """本段涉及的会话：{sid16: 完整会话id}＝打起点的会话＋当前会话"""
    sids = {}
    b_sid, c_sid = seg["row"].get("sid"), sid16()
    if b_sid:
        sids[b_sid] = seg["row"].get("session") or b_sid
    if c_sid:
        sids[c_sid] = session_id() or c_sid
    return sids


def sid_seen(sid):
    """宿主有没有计时底账：底账里出现过这个会话的行即算有"""
    if not sid:
        return False
    needle = '"sid": "%s"' % sid
    needle_tight = '"sid":"%s"' % sid
    for f in activity_files():
        try:
            with io.open(str(f), encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    if needle in line or needle_tight in line:
                        return True
        except OSError:
            continue
    return False


def net_of(seg, data, now, children=()):
    """本段 agent 净操作毫秒数、取数来源：证据并集 − 本段内嵌套的其他阶段段"""
    sids = seg_sids(seg)
    t0 = parse_ts(seg["t0"])
    spans, src = evidence_spans(sids, t0, now, children)
    nested = []
    for s in data["closed"]:
        a, b = parse_ts(s["t0"]), parse_ts(s["t1"])
        if s["phase"] != seg["phase"] and a and b and a >= t0:      # 只扣"开在本段之内"的段；包着本段的大段不扣
            nested.append((a, b))
    return max(0, union_ms(spans, t0, now) - union_ms(nested, t0, now)), src, sids


def active_of(seg, now, children=()):
    """活跃时长：只取「工具调用聚簇」这一路（相邻 ≤180 秒），剔掉回合内的停顿/系统延迟。
    v1.9 立：净耗时（三路并集）仍是正本，活跃时长作**稳健下限**，用于降幅判定。"""
    t0 = parse_ts(seg["t0"])
    cls = []
    for s in sorted(set(list(seg_sids(seg)) + [c[:16] for c in children])):
        rows = _activity_rows(s, t0 - timedelta(seconds=SNAP_S), now, "span")
        cls += clusters([(t, ev) for t, ev in rows if t >= t0])
    return union_ms(cls, t0, now)


def load_children(files, rnd):
    """--children-file 每行 {"sid","title","round","role","ts"}；round 与当前轮不同则跳过（空 round 不跳）"""
    out = []
    for f in files or []:
        try:
            text = Path(f).read_text(encoding="utf-8")
        except OSError:
            continue
        for line in text.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                j = json.loads(line)
            except ValueError:
                continue
            if not isinstance(j, dict):
                continue
            cr = str(j.get("round") or "").strip()
            cur = (rnd or "").strip()
            # 登记方常写短标签（质疑轮1），时间线轮次带前缀（优化后·质疑轮1）→ 允许后缀匹配
            if cr and cr != cur and not cur.endswith(cr):
                continue
            sid = str(j.get("sid") or "").strip()
            if sid:
                out.append(sid)
    return list(dict.fromkeys(out))


def compute_end(rid, seg, data, now, phase, artifact, evidence, rnd, run_id, actor, note, children=()):
    """end 的公共算法（end 命令与自动收口共用）→ (行, 说明)
    口径：执行轮＝起止墙钟；其余段有底账就按净耗时（宁小勿大，用户等待一律不计）；
    段内无底账＝如实标 unknown；墙钟只用于完全没有底账设施的宿主。"""
    t0 = parse_ts(seg["t0"])
    elapsed = int((now - t0).total_seconds() * 1000)
    agent_ms, src, sids = net_of(seg, data, now, children)
    why, extra = "", {}
    if phase == "run":
        kind, net = "wall", elapsed
    elif agent_ms > 0:
        kind, net = "net", agent_ms
    elif src:
        kind, net = "unknown", 0
        extra = {"endKind": "nodata"}
        why = "证据全部落在嵌套的其他阶段段内，本段自身净耗时不足记，只记起止跨度"
    elif any(sid_seen(s) for s in sids):
        kind, net = "unknown", 0
        extra = {"endKind": "nodata"}
        why = "段内没有工具底账，净耗时无法判定，只记起止跨度"
    else:
        kind, net = "wall", elapsed
        why = "宿主无计时底账，按起止墙钟计"
    active = 0 if phase == "run" else active_of(seg, now, children)
    row = close_row(rid, seg, now, kind, net, agent_ms, elapsed, src, artifact, evidence,
                    "；".join(x for x in (note, why) if x), extra, active=active)
    if rnd:
        row["round"] = rnd
    if run_id:
        row["run_id"] = run_id
    if actor:
        row["actor"] = actor
    return row, why


# ───────── 报告 ─────────
def summarize(data):
    per = {c: {"n": 0, "ms": 0, "overlap_ms": 0, "agent": 0, "active": 0, "t0": None, "t1": None,
               "kinds": set(), "art": "", "ev": ""}
           for c in PINDEX}
    items = {c: [] for c in PINDEX}
    for s in data["closed"]:
        r, p = s["row_end"], per[s["phase"]]
        p["n"] += 1
        items[s["phase"]].append((parse_ts(s["t0"]), parse_ts(s["t1"]), int(r.get("net_ms") or 0)))
        p["agent"] += int(r.get("agent_ms") or r.get("net_ms") or 0)
        p["active"] += int(r.get("active_ms") or 0)
        p["t0"] = s["t0"] if p["t0"] is None else min(p["t0"], s["t0"])
        p["t1"] = s["t1"] if p["t1"] is None else max(p["t1"], s["t1"])
        p["kinds"].add(str(r.get("duration_kind")))
        p["art"], p["ev"] = r.get("artifact") or "", r.get("evidence") or ""
    for c, p in per.items():
        p["ms"], p["overlap_ms"] = union_totals(items[c])
    return per


def build_md(rid, data, now):
    per = summarize(data)
    sh = lambda ts: ts[:19]                                   # 表内只列到秒；时区恒为北京时间
    all_items = [(parse_ts(s["t0"]), parse_ts(s["t1"]),
                  int((s.get("row_end") or {}).get("agent_ms") or (s.get("row_end") or {}).get("net_ms") or 0))
                 for s in data["closed"]]
    grand, grand_ov = union_totals(all_items)
    L = [f"# {rid} 时间线（各步骤耗时）", "",
         f"> 数据源：{rid}{SUF}.jsonl（只追加；本文件由 timeline_mark.py 派生，勿手改）· 口径正本：《计时与时间线规范》现行版（公司包\标准体系） · 生成 {fmt_dt(now)}",
         "> 净耗时（net）＝只计 agent 操作时间（主会话回合＋子代理运行），不含您思考、答复、等待的时间；"
         "执行轮（wall）＝从开始测试到本轮收尾的起止时间。", "",
         "## 一、分阶段汇总", "",
         "| 段 | 阶段 | 开始 | 结束 | 耗时 | 重叠 | 口径 | 段数 | 证据（最近一段） |",
         "| --- | --- | --- | --- | --- | --- | --- | ---: | --- |"]
    for code, no, name, _req in PHASES:
        p = per[code]
        un = [u for u in data["unknown"] if u["phase"] == code]
        if p["n"]:
            L.append(f"| {no} | {name} | {sh(p['t0'])} | {sh(p['t1'])} | {fmt_dur(p['ms'])} | "
                     f"{fmt_dur(p['overlap_ms'])} | {'/'.join(sorted(p['kinds']))} | {p['n']} | "
                     f"{(p['ev'] or '—').replace('|', '／')} |")
        elif un:
            L.append(f"| {no} | {name} | — | — | 未计时 | — | unknown | 0 | 已申报 {len(un)} 次（见三） |")
    if data["closed"]:
        ts_all = [t for t in ([parse_ts(s["t0"]) for s in data["closed"]] + [parse_ts(s["t1"]) for s in data["closed"]])
                  if t]
        if ts_all:
            L.append(f"| 合计 | — | {sh(fmt_dt(min(ts_all)))} | {sh(fmt_dt(max(ts_all)))} | {fmt_dur(grand)} | "
                     f"{fmt_dur(grand_ov)} | — | {len(data['closed'])} | — |")
    runwall = sum(p["ms"] for p, c in zip(per.values(), PINDEX) if c == "run")
    L += ["", f"**agent 净操作合计：{fmt_dur(grand)}**（其中执行轮按起止墙钟计为 {fmt_dur(runwall)}；"
          "跨段之间您思考、答复、等待的时间不计"
          + (f"；段间重叠 {fmt_dur(grand_ov)} 已按并集去重" if grand_ov else "") + "）", "", "## 二、逐段明细", "",
          "| 阶段 | 轮次/回合 | 开始 | 结束 | 耗时 | 活跃时长 | agent 净操作 | 取数来源 | 产出物 | 证据 |",
          "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
    for s in sorted(data["closed"], key=lambda s: s["t0"]):
        r = s["row_end"]
        L.append(f"| {PSEG[s['phase']]}{PNAME[s['phase']]} | {r.get('round') or '—'} | {sh(s['t0'])} | {sh(s['t1'])} | "
                 f"{fmt_dur(r.get('net_ms'))} | {fmt_dur(r.get('active_ms'))} | {fmt_dur(r.get('agent_ms'))} | {r.get('sources') or '—'} | "
                 f"{(r.get('artifact') or '—').replace('|', '／')} | {(r.get('evidence') or '—').replace('|', '／')} |"
                 + ("" if not r.get("endKind") else f" 〔{r.get('endKind')}〕"))
    for s in sorted(data["open"], key=lambda s: s["t0"]):
        L.append(f"| {PSEG[s['phase']]}{PNAME[s['phase']]} | {s['row'].get('round') or '—'} | {sh(s['t0'])} | 进行中 | — | — | — | — | 起而无终（未收口） |")
    L += ["", "## 三、未计时申报（unknown）", "", "| 阶段 | 申报时间 | 原因 |", "| --- | --- | --- |"]
    for u in sorted(data["unknown"], key=lambda u: u["ts"]):
        L.append(f"| {PSEG[u['phase']]}{PNAME[u['phase']]} | {sh(u['ts'])} | {(u.get('note') or '—').replace('|', '／')} |")
    L += ["", "## 四、口径说明", "",
          "- 时间一律北京时间，年月日时分秒；同一段的起止在时间线与执行账本批次行两处必须一致。",
          "- 净耗时由工具取底账自动算（主会话回合起止／子代理运行区间／工具调用时刻三路并集），不手填；"
          "漏记的阶段只能如实申报 unknown，不补造。",
          "- 执行轮按起止墙钟计；agent 净操作列另列供对照，两者差得远说明轮内有等待。",
          "- 取数来源只写\"工具时刻\"的段＝回合起止钩子尚未生效，单次超过 3 分钟的长命令会被少算；"
          "口径为 unknown 的段＝段内没有底账（整段在一次长命令内，或等答复期间没有操作），无法判定净耗时，只记起止跨度。",
          f"- 本表只统计 {EFFECTIVE[:16]} 之后真实打点的段；此前已完成的阶段不补录。", ""]
    text = "\n".join(L)
    meta = f"<!-- timeline_meta segments={len(data['closed'])} rows={len(data['closed']) + len(data['open']) + len(data['unknown'])} -->"
    return text + "\n" + meta + "\n"


def write_md(path, text, force=False):
    """派生视图覆盖写；新表比旧表更薄（段/行更少）＝先探源，拒覆盖"""
    if path.exists() and not force:
        try:
            m = re.search(r"<!-- timeline_meta segments=(\d+) rows=(\d+) -->", path.read_text(encoding="utf-8"))
            n = re.search(r"<!-- timeline_meta segments=(\d+) rows=(\d+) -->", text)
            if m and n and (int(n.group(1)) < int(m.group(1)) or int(n.group(2)) < int(m.group(2))):
                print("[RED] 新时间线比旧表更薄（段/行变少），已拒绝覆盖——先查 jsonl 是否被改动；确需覆盖加 --force")
                return False
        except OSError:
            pass
    tmp = path.with_name(path.name + ".tmp")
    with io.open(str(tmp), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(str(tmp), str(path))
    return True


def refresh_md(rid, data, force=False):
    path = timeline_dir_of(rid) / f"{rid}{SUF}.md"
    return write_md(path, build_md(rid, data, now_dt()), force), path


_DIR_OVERRIDE = None


def timeline_dir_of(rid):
    return timeline_dir(_DIR_OVERRIDE)


def load(rid_override, dir_override):
    """→ (落盘 id, jsonl 路径)；id 归并提示直接打印"""
    global _DIR_OVERRIDE
    _DIR_OVERRIDE = dir_override or None
    tdir = timeline_dir(_DIR_OVERRIDE)
    rid, notes = resolve_id(rid_override, tdir)
    for m in notes:
        print("[i] " + m)
    return rid, tdir / f"{rid}{SUF}.jsonl"


def seg_ms(s):
    r = s["row_end"]
    return int(r.get("agent_ms") or r.get("net_ms") or 0)


def print_cumulative(rid, data, phase):
    closed = data["closed"]
    items = lambda ss: [(parse_ts(s["t0"]), parse_ts(s["t1"]), seg_ms(s)) for s in ss]
    n = len([s for s in closed if s["phase"] == phase])
    tot, _ = union_totals(items([s for s in closed if s["phase"] == phase]))
    grand, ov = union_totals(items(closed))      # 合计取并集，与 report md 同一口径
    print(f"   本阶段累计 {n} 段 · {fmt_dur(tot)}；全流程 agent 净操作合计 {fmt_dur(grand)}"
          + (f"（段间重叠 {fmt_dur(ov)} 已按并集去重）" if ov else "")
          + f"（时间线：{rid}{SUF}.md）")


# ───────── 生成侧前后对比（规范第十六，2026-12-10 立） ─────────
GROUPS = [("采集段", ("lanhu", "locate", "qa")),
          ("生成段", ("generate",)),
          ("复核交付段", ("challenge", "deliver"))]
ALL6 = tuple(c for _n, cs in GROUPS for c in cs)
TCS_TOL = 0.2                                  # 两轮条数差 >20% → 只认单耗降幅（防删用例换提速）


def _seg_round(s):
    return str((s.get("row_end") or {}).get("round") or (s.get("row") or {}).get("round") or "").strip()


def round_table(data, tag):
    """→ {阶段码: {"n": 段数, "ms": 净耗时(并集), "overlap_ms": 重叠, "spans": [(t0,t1,ms)]}}；
    取 round 等于 tag 或以「tag·」开头的已收口段（§十六.3 v1.8 组合标签：基线·第1问 归入 基线 轮；
    拼写不符仍查不到；禁按阶段累加混轮；合计取区间并集去重）"""
    per = {c: {"n": 0, "ms": 0, "overlap_ms": 0, "spans": []} for c in PINDEX}
    for s in data["closed"]:
        r = _seg_round(s)
        if not (r == tag or r.startswith(tag + "·")):
            continue
        p = per[s["phase"]]
        p["n"] += 1
        p["spans"].append((parse_ts(s["t0"]), parse_ts(s["t1"]), seg_ms(s)))
    for p in per.values():
        p["ms"], p["overlap_ms"] = union_totals(p["spans"])
    return per


def pct_cut(base, after):
    """降幅＝(基线−优化后)÷基线×100；正＝变快，负＝倒退；基线为 0 → None（不可比）"""
    if not base:
        return None
    return (base - after) * 100.0 / base


def fmt_cut(v):
    return "—" if v is None else f"{v:.1f}%"


def fmt_spt(ms, tcs):
    """单耗：秒/条（ms 为 None 或条数缺失 → —）"""
    if ms is None or not tcs:
        return "—"
    return f"{ms / 1000.0 / tcs:.1f}"


def active_table(data, tags):
    """按段累加活跃时长（工具聚簇），用于 compare 的稳健下限（匹配规则同 round_table）"""
    per = {c: 0 for c in PINDEX}
    for s in data["closed"]:
        r = _seg_round(s)
        if not (r == tags or r.startswith(tags + "·")):
            continue
        per[s["phase"]] += int(s["row_end"].get("active_ms") or 0)
    return per


def cmd_compare(a):
    """生成侧前后对比：按 round 标签分组，出「基线→优化后＋降幅」，禁手填、禁跨轮累加。
    支持 --base-id/--after-id 分别加载两条时间线（跨册名对比，替代单一 --id）"""
    bid, aid = (getattr(a, "base_id", "") or "").strip(), (getattr(a, "after_id", "") or "").strip()
    if bid or aid:
        rid_b, path_b = load(bid or a.id, a.dir)
        rid_a, path_a = load(aid or a.id, a.dir)
    else:
        if not (getattr(a, "id", "") or "").strip():
            print("[RED] compare 需要 --id，或用 --base-id 与 --after-id 分别指定两条时间线")
            return 2
        rid_b, path_b = load(a.id, a.dir)
        rid_a, path_a = rid_b, path_b
    rid = rid_b if rid_b == rid_a else f"{rid_b} → {rid_a}"
    data_b, data_a = segments(read_rows(path_b)), segments(read_rows(path_a))
    base, after = (a.base or "").strip(), (a.after or "").strip()
    tb, ta = round_table(data_b, base), round_table(data_a, after)
    if not any(v["n"] for v in tb.values()):
        print(f"[RED] 基线轮「{base}」没有任何已收口段：先按 --round \"{base}\"（无子轮）或 \"{base}·<子轮>\"（如 {base}·第1问）打基线，或核对标签拼写。")
        return 2
    if not any(v["n"] for v in ta.values()):
        print(f"[RED] 优化后轮「{after}」没有任何已收口段：先跑优化后轮并打点（\"{after}\" 或 \"{after}·<子轮>\"），或核对标签拼写。")
        return 2
    yellow, red, notes = [], [], []
    un = {u["phase"] for u in data_b["unknown"] + data_a["unknown"]}
    rows = []
    for name, codes in GROUPS + [("环节合计", ALL6)]:
        b, _ovb = union_totals([x for c in codes for x in tb[c]["spans"]])
        v, _ova = union_totals([x for c in codes for x in ta[c]["spans"]])
        nb = sum(tb[c]["n"] for c in codes)
        nv = sum(ta[c]["n"] for c in codes)
        miss = [c for c in codes if (tb[c]["n"] == 0) != (ta[c]["n"] == 0)]   # 一轮有一轮无＝不对称
        zero = [c for c in codes if tb[c]["n"] == 0 and ta[c]["n"] == 0]      # 两轮都没做＝不进分母
        tag = " ⚠" if miss else ""
        for c in miss:
            (notes if c in un else yellow).append(f"{PNAME[c]}（{c}）{'已申报未计时' if c in un else '仅一轮有段'}")
        for c in zero:
            if PREQ[c]:
                notes.append(f"{PNAME[c]}（{c}）两轮均 0 段（未做该段，不进降幅分母）")
        rows.append((name + tag, nb, b, nv, v, pct_cut(b, v), miss))
    tcs_b, tcs_a = a.tcs_base or 0, a.tcs_after or 0
    print(f"📊 采集生成前后对比 · {rid} · 基线「{base}」→ 优化后「{after}」")
    srcs = (f"{rid_b}{SUF}.jsonl" if rid_b == rid_a else f"{rid_b}{SUF}.jsonl → {rid_a}{SUF}.jsonl")
    print(f"   口径：净耗时（net＝agent 净操作，用户等待不计）；数据源 {srcs}；"
          f"按 round 标签分组，禁跨轮累加（段重叠按并集去重）")
    print()
    print("▼ 以下表可整块粘进《采集生成记录》（耗时栏禁手改；优化内容/卡点由人填）")
    print()
    print("| 环节 | 基线段数 | 基线耗时 | 优化后段数 | 优化后耗时 | 差 | 降幅 |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for name, nb, b, nv, v, cut, _m in rows:
        print(f"| {name} | {nb} | {fmt_dur(b)} | {nv} | {fmt_dur(v)} | {fmt_dur(b - v)} | {fmt_cut(cut)} |")
    if tcs_b or tcs_a:
        print()
        print("| 环节 | 基线单耗（秒/条） | 优化后单耗（秒/条） | 归一化降幅 |")
        print("| --- | ---: | ---: | ---: |")
        for name, nb, b, nv, v, cut, _m in rows:
            sb, sv = fmt_spt(b, tcs_b), fmt_spt(v, tcs_a)
            cn = pct_cut(b / tcs_b, v / tcs_a) if (tcs_b and tcs_a and b and v) else None
            print(f"| {name} | {sb}{'' if tcs_b else '（缺条数）'} | {sv}{'' if tcs_a else '（缺条数）'} | {fmt_cut(cn)} |")
        if tcs_b and tcs_a and tcs_b > 0 and abs(tcs_a - tcs_b) / float(tcs_b) > TCS_TOL:
            notes.append(f"两轮条数差 {(tcs_a - tcs_b) / float(tcs_b) * 100:+.1f}%（>20%）"
                         f"→ 只认归一化（秒/条）降幅，总量降幅不可采信")
        if tcs_b and tcs_a and tcs_a < tcs_b:
            yellow.append(f"优化后条数 {tcs_a} < 基线 {tcs_b}：先确认不是靠删用例换提速（§十六.4）")
    else:
        notes.append("未给 --tcs-base/--tcs-after：只出总量降幅，条数差 >20% 时不可采信（§十六.4）")
    total = rows[-1]
    # 判定口径唯一：两轮条数都给了＝归一化（秒/条），否则＝总量；禁按有利者挑
    cut_n = pct_cut(total[2] / tcs_b, total[4] / tcs_a) if (tcs_b and tcs_a and total[2] and total[4]) else None
    judge, jname = (cut_n, "归一化（秒/条）") if cut_n is not None else (total[5], "总量")
    print()
    if total[5] is None:
        red.append("环节合计降幅算不出（基线为 0 或该段未打点）")
    elif a.target > 0:
        verdict = "达标" if judge is not None and judge >= a.target else "未达标"
        print(f"结论：环节合计 {fmt_dur(total[2])} → {fmt_dur(total[4])}，降幅 {fmt_cut(total[5])}"
              f"；判定口径={jname} {fmt_cut(judge)}，达标线 {a.target:.0f}% → {verdict}")
    else:
        print(f"结论：环节合计 {fmt_dur(total[2])} → {fmt_dur(total[4])}，降幅 {fmt_cut(total[5])}"
              f"（判定口径={jname} {fmt_cut(judge)}）")
    ab, aa = active_table(data_b, base), active_table(data_a, after)
    tb_a = sum(ab[c] for c in ALL6)
    ta_a = sum(aa[c] for c in ALL6)
    print(f"活跃时长（工具聚簇·稳健下限）：{fmt_dur(tb_a)} → {fmt_dur(ta_a)}，降幅 {fmt_cut(pct_cut(tb_a, ta_a))}")
    ov_b_all = union_totals([x for c in ALL6 for x in tb[c]["spans"]])[1]
    ov_a_all = union_totals([x for c in ALL6 for x in ta[c]["spans"]])[1]
    if ov_b_all or ov_a_all:
        notes.append(f"段重叠已按并集去重（overlap_ms）：基线 {fmt_dur(ov_b_all)}、优化后 {fmt_dur(ov_a_all)}")
    for y in dict.fromkeys(yellow):
        print(f"[黄] {y}")
    for n in dict.fromkeys(notes):
        print(f"[i] {n}")
    for r in dict.fromkeys(red):
        print(f"[RED] {r}")
    print(f"[{'RED' if red else ('YELLOW' if yellow else 'GREEN')}] compare 退出码 "
          f"{2 if red else (1 if yellow else 0)}（0=两轮齐且可比／1=可比但有黄项／2=红）")
    return 2 if red else (1 if yellow else 0)


# ───────── 命令 ─────────
def cmd_begin(a):
    rid, path = load(a.id, a.dir)
    data = segments(read_rows(path))
    now = now_dt()
    for seg in [s for s in data["open"] if s["phase"] == a.phase]:
        agent_ms, src, _ = net_of(seg, data, now)
        span_s = int((now - parse_ts(seg["t0"])).total_seconds())
        if agent_ms > 600000:
            kind, net, note = "unknown", 0, "未收口且底账跨度达 %d 秒（>10 分钟，明显跨越无关工作），按未计时申报处理" % span_s
        else:
            kind, net = ("net", agent_ms) if agent_ms > 0 else ("unknown", 0)
            note = "上一段未收口（会话中断或漏记 end），系统按底账自动收口"
        row = close_row(rid, seg, now, kind, net, agent_ms, span_s * 1000,
                        src, seg["row"].get("artifact") or "—", "底账自动收口", note, {"endKind": "auto"})
        append_row(path, row)
        data = segments(read_rows(path))
        print(f"[i] 「{tag_of(a.phase, seg['row'].get('round'))}」上一段未收口，已按底账自动收口（净 {fmt_dur(agent_ms) if agent_ms else '无底账，标 unknown'}）")
    t0, snapped = now, False
    c_sid = sid16()
    if c_sid:
        _, open_t, _ = turn_spans(_activity_rows(c_sid, now - timedelta(seconds=SNAP_S), now, "span"))
        if open_t is not None:
            t0, snapped = open_t, True
    snap0 = t0
    ends = [e for e in (parse_ts(s["t1"]) for s in data["closed"]) if e]
    if ends:                                     # 段不重叠：回吸后的起点不早于本时间线最晚已收口段结束，且不超过 now
        t0 = min(now, max(t0, max(ends)))
        if snapped and t0 != snap0:
            snapped = False
    row = base_row(rid, a.phase, a.actor)
    row["ts"] = fmt_dt(t0)                       # 回吸起点必须落账：段计时只认 row["ts"]（segments 取 t0），否则 SNAP_S 是死代码
    row.update({"event": a.phase + "_start", "duration_kind": "wall" if a.phase == "run" else "net",
                "round": a.round or "", "run_id": a.run_id or "", "artifact": a.artifact or "", "note": a.note or ""})
    append_row(path, row)
    print(f"⏱ [{tag_of(a.phase, a.round)}] 开始 {row['ts']}" + ("（起点取本回合开始）" if snapped else ""))
    if a.phase == "qa" and not (a.round or "").strip():
        print("[i] qa 未带 --round：答疑应按“每问/每批一段”打点，建议 --round \"第N批-Qx/Qy\"，否则时间线无法按批对账")
    return 0


def cmd_end(a):
    art = str(getattr(a, "artifact", "") or "")
    if not art or not Path(art).is_file():
        print(f"[RED] 产出物不存在：{art or '（空）'}——end 必须指向已落盘的产出（无产出的段用 miss 如实申报）")
        return 1
    rid, path = load(a.id, a.dir)
    data = segments(read_rows(path))
    seg = next((s for s in data["open"] if s["phase"] == a.phase), None)
    if seg is None:
        print(f"[RED] 「{tag_of(a.phase, a.round)}」没有进行中的段（终而无始）：先 begin 再 end；整段都漏了用 miss 如实申报，禁补造。")
        return 2
    now = now_dt()
    t0 = parse_ts(seg["t0"])
    elapsed_s = (now - t0).total_seconds() if t0 else 999
    cur_round = (a.round or seg["row"].get("round") or "").strip()
    children = load_children(getattr(a, "children_file", []) or [], cur_round)
    probe = compute_end(rid, seg, data, now, a.phase, a.artifact, a.evidence, a.round, a.run_id, a.actor, a.note,
                        children)
    row, why = probe
    # 闸 A（v1.10）：0 秒假段拒收——begin/end 同命令或漏打点，区间内无任何底账
    if a.phase != "run" and elapsed_s < 3 and not int(row.get("agent_ms") or 0) and not getattr(a, "force_short", False):
        print(f"[RED] 「{tag_of(a.phase, a.round)}」起止仅 {elapsed_s:.0f} 秒且区间内无底账：疑似 begin/end 写在同一条命令或漏打点。\n"
              f"      本段**未落盘**。产物已存在 → 改用 miss 如实申报；确实要记这一次 → 加 --force-short 并接受 wall 口径。")
        return 2
    if a.phase != "run" and elapsed_s < 3 and not int(row.get("agent_ms") or 0) and getattr(a, "force_short", False):
        row["note"] = (row.get("note") or "") + "〔--force-short：短段且无底账，按墙钟计，人工确认〕"
    # 收段校验（v1.12）：产出晚于收段只告警仍记录；actor 不在阶段允许集合只告警仍记录
    try:
        mt = datetime.fromtimestamp(Path(art).stat().st_mtime, BJ).replace(microsecond=0)
    except OSError:
        mt = None
    if mt and mt > now + timedelta(seconds=2):
        print(f"[RED] 产出晚于收段：{art} 修改时间 {fmt_dt(mt)} 晚于收段 {fmt_dt(now)}（仍记录）")
        row["note"] = "；".join(x for x in (row.get("note"), f"产出晚于收段（mtime {fmt_dt(mt)}）") if x)
    act = str(row.get("actor") or "").strip()
    allowed = PHASE_ACTORS.get(a.phase, set())
    if act and act not in allowed:
        print(f"[WARN] actor「{act}」不是「{tag_of(a.phase, row.get('round'))}」允许的技能"
              f"（允许：{'／'.join(sorted(allowed)) or '无'}；仍记录）")
    append_row(path, row)
    data = segments(read_rows(path))
    ok, md = refresh_md(rid, data)
    tag = tag_of(a.phase, row["round"])
    if row["duration_kind"] == "wall" and a.phase == "run":
        print(f"⏱ [{tag}] 结束 {fmt_dt(now)} · 耗时 {fmt_dur(row['net_ms'])}（执行轮按起止计）· 其中 agent 净操作 {fmt_dur(row['agent_ms'])}")
    elif row["duration_kind"] == "net":
        print(f"⏱ [{tag}] 结束 {fmt_dt(now)} · 净耗时 {fmt_dur(row['net_ms'])}（不含您答复期间）")
    elif row["duration_kind"] == "unknown":
        print(f"⏱ [{tag}] 结束 {fmt_dt(now)} · 起止 {fmt_dur(row['elapsed_ms'])}（{why}）")
    else:
        print(f"⏱ [{tag}] 结束 {fmt_dt(now)} · 起止 {fmt_dur(row['net_ms'])}（墙钟：{why}）")
    if row["duration_kind"] == "net" and sid16() and "回合起止" not in row["sources"]:
        print("   ⚠ 回合起止钩子尚未生效（重开会话后生效），本段按工具调用时刻估算，长命令会被少算")
    print_cumulative(rid, data, a.phase)
    if not ok:
        return 2
    return 0


def cmd_miss(a):
    rid, path = load(a.id, a.dir)
    codes = [c.strip() for c in a.phase.split(",") if c.strip()]
    bad = [c for c in codes if c not in PINDEX]
    if bad or not codes:
        print(f"[RED] 阶段码非法：{bad or '空'}（合法码见 phases）")
        return 2
    for c in codes:
        row = base_row(rid, c, a.actor)
        row.update({"event": c + "_unknown", "duration_kind": "unknown", "note": a.reason})
        append_row(path, row)
    data = segments(read_rows(path))
    refresh_md(rid, data)
    print("已申报未计时（unknown）：" + "、".join(tag_of(c, "") for c in codes) + f"｜原因：{a.reason}")
    print(f"   全流程 agent 净操作合计 {fmt_dur(union_totals([(parse_ts(s['t0']), parse_ts(s['t1']), seg_ms(s)) for s in data['closed']])[0])}（时间线：{rid}{SUF}.md）")
    return 0


def cmd_status(a):
    rid, path = load(a.id, a.dir)
    data = segments(read_rows(path))
    red, warn = [], []
    print(f"── timeline_status：{rid}（{path}）")
    for code, no, name, _req in PHASES:
        cs = [s for s in data["closed"] if s["phase"] == code]
        un = [u for u in data["unknown"] if u["phase"] == code]
        op = [s for s in data["open"] if s["phase"] == code]
        if op:
            state = "进行中（自 {0}）".format("、".join(sorted(s["t0"][:19] for s in op)))
            red.append(f"{tag_of(code, '')} 起而无终（进行中未收口）")
        elif cs:
            und = [s for s in cs if s["row_end"].get("duration_kind") == "unknown"]
            state = "已计时 {0} 段 · {1}".format(len(cs) - len(und), fmt_dur(sum(seg_ms(s) for s in cs)))
            if und:
                state += "（另有 {0} 段净耗时无法判定，只记起止）".format(len(und))
        elif un:
            state = "未计时（已申报 {0} 次）".format(len(un))
        else:
            state = "未开始"
        if PREQ[code] and a.upto and PINDEX[code] < PINDEX[a.upto] and not cs and not un and not op:
            state += "  ← 必经段，缺计时也未申报"
            red.append(f"{tag_of(code, '')} 必经段缺计时也未申报")
        print(f"  {no} {name}　{state}")
    # 漏记探测：本需求用过的会话里调过某技能，却没有任何对应阶段的段
    sids = {}
    for s in data["closed"] + data["open"]:
        if s["row"].get("sid"):
            sids[s["row"]["sid"]] = True
    if sids:
        t_from = parse_ts(min(s["t0"] for s in data["closed"] + data["open"])) or now_dt()
        have = {s["phase"] for s in data["closed"] + data["open"]}
        for sid in sids:
            for t, skill in _activity_rows(sid, t_from, now_dt() + timedelta(minutes=5), "skill"):
                phs = SKILL_PHASE.get(skill)
                if not phs:
                    continue
                if not (have & set(phs)):
                    names = "／".join(tag_of(p, "") for p in phs)
                    warn.append(f"{fmt_dt(t)[:19]} 调过 {skill}，但「{names}」没有任何计时段——属本需求请补 begin/end 或 miss 申报")
    qa_no_round = [s for s in data["closed"]
                   if s["phase"] == "qa" and not ((s.get("row_end") or {}).get("round") or "").strip()]
    if qa_no_round:
        warn.append(f"qa 有 {len(qa_no_round)} 段未带 --round，无法按批对账（答疑应每问/每批一段）")
    # 段重叠（v1.12）：只告警不改退出码；嵌套子段/并行属预期，逐对列出重叠秒数
    cs_all = sorted(data["closed"], key=lambda s: s["t0"])
    for i, s1 in enumerate(cs_all):
        a0, a1 = parse_ts(s1["t0"]), parse_ts(s1["t1"])
        if not (a0 and a1):
            continue
        for s2 in cs_all[i + 1:]:
            b0, b1 = parse_ts(s2["t0"]), parse_ts(s2["t1"])
            if not (b0 and b1) or b0 >= a1:
                continue
            ov = int((min(a1, b1) - max(a0, b0)).total_seconds())
            if ov > 0:
                print(f"  [WARN] 重叠：{tag_of(s1['phase'], _seg_round(s1))} {s1['t0'][:19]}~{s1['t1'][:19]} 与 "
                      f"{tag_of(s2['phase'], _seg_round(s2))} {s2['t0'][:19]}~{s2['t1'][:19]} 重叠 {ov} 秒"
                      f"（合计按并集去重）")
    for w in sorted(set(warn)):
        print(f"  ⚠ {w}")
    # 闸 C（v1.10）：子轮次对账——阶段级“已计时”不能掩盖子轮缺失
    exp = [x.strip() for x in (getattr(a, "expect_rounds", "") or "").split(",") if x.strip()]
    if exp:
        rounds = {(s.get("row_end") or {}).get("round") or "" for s in data["closed"]}
        miss_n = len(data["unknown"])
        for r in exp:
            if not any(x == r or x.startswith(r + "·") for x in rounds):
                red.append(f"子轮「{r}」没有任何计时段（阶段可能已计时，但该子轮缺）"
                           + ("" if miss_n else "；漏记用 miss 申报"))
    print(f"  全流程 agent 净操作合计 {fmt_dur(union_totals([(parse_ts(s['t0']), parse_ts(s['t1']), seg_ms(s)) for s in data['closed']])[0])}"
          f"（已计时 {sum(1 for p in PHASES if any(s['phase'] == p[0] for s in data['closed']))} 个阶段；时间线：{path.with_suffix('.md').name}）")
    if red:
        for r in red:
            print(f"  ✗ {r}")
        print("结论：[RED] 处置：漏记→ miss 如实申报；起而无终→ 续跑同阶段会自动收口，或补 end；禁事后补造耗时")
        return 1
    if getattr(a, "upto", ""):
        print("结论：[GREEN] 无起而无终，必经段均已计时或申报")
    else:
        print("结论：[GREEN] 无起而无终（未给 --upto：必经段齐全未校验；验门请带 --upto <阶段码>）")
    return 0


def cmd_report(a):
    rid, path = load(a.id, a.dir)
    data = segments(read_rows(path))
    ok, md = refresh_md(rid, data, a.force)
    print(md)
    if not ok:
        return 2
    print_cumulative(rid, data, "run")
    print(f"已重出时间线：{md}")
    return 0


def cmd_phases(_a):
    print(f"{'阶段码':10} {'段':4} {'名称':14} 常规必经")
    for code, no, name, req in PHASES:
        print(f"{code:10} {no:4} {name:16} {'是' if req else '否（做过才计）'}")
    print("\n常规必经＝--upto 之前的必经段须已计时或已申报；执行轮每轮一段（--run-id 对齐账本 run_start 行）。")
    return 0


def selftest():
    import shutil
    import timeline_check
    ok = True

    def eq(name, got, exp):
        nonlocal ok
        good = got == exp
        ok = ok and good
        print(f"  {'✓' if good else '✗'} {name}：{got!r}" + ("" if good else f"（应为 {exp!r}）"))

    D = lambda h, m=0, s=0: datetime(2026, 11, 25, h, m, s, tzinfo=BJ)
    # ① 回合配对
    rows = [(D(9), "turn_in"), (D(9, 0, 30), "post"), (D(9, 2), "turn_out"),                # 回合1：2 分钟
            (D(9, 30), "turn_in"), (D(9, 30, 30), "post"), (D(9, 33), "turn_out"),          # 回合2：3 分钟（用户间隔 28 分钟不计）
            (D(9, 40), "post"), (D(9, 42), "turn_out"),                                     # 续跑回合（无 turn_in）：从 9:33 起算
            (D(10), "turn_in"), (D(10, 1), "post"), (D(10, 5), "turn_in")]                  # 被打断回合：算到 10:01
    sp, open_t, _ = turn_spans(rows)
    eq("回合配对·已收口区间数（另 1 个进行中）", len(sp), 4)
    eq("回合配对·续跑回合起点", sp[2][0], D(9, 33))
    eq("回合配对·被打断回合止点", sp[3][1], D(10, 1))
    eq("回合配对·进行中回合", open_t, D(10, 5))
    # ② 聚簇与并集
    cl = clusters([(D(9), "post"), (D(9, 2), "post"), (D(9, 2, 30), "post"), (D(9, 10), "post")])
    eq("聚簇·段数", len(cl), 2)
    eq("并集·裁窗", union_ms([(D(9), D(9, 10)), (D(9, 5), D(9, 20))], D(9, 3), D(9, 15)), 12 * 60 * 1000)
    eq("归同名·去版本", norm_id("仓内作业价格 11.30 v3.3"), "仓内作业价格")
    eq("归同名·去批次", norm_id("对客报价_11.30"), "对客报价")
    eq("归同名·原样", norm_id("云仓账单"), "云仓账单")
    eq("归同名·字母V不算版本", norm_id("TestV2"), "TestV2")
    # ③ 端到端：临时目录＋注入时钟＋合成底账/子代理元数据
    tmp = Path(tempfile.mkdtemp(prefix="tl_selftest_"))
    old = {k: os.environ.get(k) for k in ("TIMELINE_DIR", "TIMELINE_ACTIVITY", "ZCODE_HOME", "ZCODE_SESSION_ID",
                                          "OPENCODE_DB")}
    try:
        act = tmp / "act"
        act.mkdir()
        (act / "agent_activity.jsonl").write_text("", encoding="utf-8")
        sid_full = "sess_selftest000000000000000000001"
        os.environ.update({"TIMELINE_DIR": str(tmp / "out"), "TIMELINE_ACTIVITY": str(act),
                           "ZCODE_HOME": str(tmp / "home"), "ZCODE_SESSION_ID": sid_full})
        sid = sid_full[:16]

        def log(ts, event, **kw):
            with io.open(str(act / "agent_activity.jsonl"), "a", encoding="utf-8", newline="\n") as f:
                f.write(json.dumps(dict({"ts": fmt_dt(ts), "event": event, "tool": "Bash", "fp": "", "sid": sid}, **kw),
                                   ensure_ascii=False) + "\n")

        def sub(name, c, e, status="completed"):
            d = tmp / "home" / "cli" / "agents" / sid_full / f"agent_{name}"
            d.mkdir(parents=True)
            (d / "metadata.json").write_text(json.dumps({"parentSessionId": sid_full, "status": status,
                                                         "createdAt": c, "completedAt": e}), encoding="utf-8")
        global _NOW

        def art(name):
            """造一个真实产出文件：end 现在校验产出存在；mtime 设成略早于收段，避开"晚于收段"告警"""
            p = tmp / "artifacts" / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("selftest", encoding="utf-8")
            ts = ((_NOW or now_dt()) - timedelta(seconds=10)).timestamp()
            os.utime(str(p), (ts, ts))
            return str(p)
        args = lambda **kw: argparse.Namespace(**kw)
        # 生成段：回合 10:00~10:10 ＋（用户间隔到 10:30 不计）回合 10:30~10:40 ＋ 子代理 10:35~10:55（回合结束后仍在跑）
        _NOW = D(10)
        cmd_begin(args(id="示例需求 11.30", phase="generate", round="", run_id="", actor="usecase-generator", note="", artifact="", dir=""))
        log(D(10), "turn_in"); log(D(10, 1), "post"); log(D(10, 10), "turn_out")
        log(D(10, 30), "turn_in"); log(D(10, 31), "post"); log(D(10, 40), "turn_out")
        sub("x1", "2026-11-25T02:35:00.000Z", "2026-11-25T02:55:00.000Z")      # 10:35~10:55 北京时间
        _NOW = D(11)
        rc = cmd_end(args(id="示例需求", phase="generate", artifact=art("示例需求_v1.md"), evidence="assemble 全绿·100 条",
                          round="", run_id="", actor="", note="", dir=""))
        eq("端到端·end 退出码", rc, 0)
        eq("端到端·归并到既有 id", (tmp / "out" / "示例需求 11.30_timeline.jsonl").exists(), True)
        ev = [json.loads(x) for x in (tmp / "out" / "示例需求 11.30_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("端到端·行数", len(ev), 2)
        eq("端到端·净耗时（10 分钟＋〔10:30,10:55〕25 分钟＝35 分钟；用户间隔 20 分钟不计）", ev[1]["net_ms"], 35 * 60 * 1000)
        eq("端到端·取数来源", set(ev[1]["sources"].split("＋")), {"子代理", "工具时刻", "回合起止"})
        eq("端到端·口径", ev[1]["duration_kind"], "net")
        # 执行轮：起止墙钟
        _NOW = D(14)
        cmd_begin(args(id="示例需求", phase="run", round="示例-R1", run_id="R1", actor="", note="", artifact="", dir=""))
        _NOW = D(14, 30)
        cmd_end(args(id="示例需求", phase="run", artifact=art("账本.jsonl"), evidence="run_start/run_end 批次行",
                     round="", run_id="", actor="", note="", dir=""))
        ev = [json.loads(x) for x in (tmp / "out" / "示例需求 11.30_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("执行轮·墙钟", (ev[-1]["duration_kind"], ev[-1]["net_ms"]), ("wall", 30 * 60 * 1000))
        # 中断段：begin 后不 end，再次 begin 自动收口
        _NOW = D(16)
        cmd_begin(args(id="示例需求", phase="qa", round="第1问", run_id="", actor="", note="", artifact="", dir=""))
        log(D(16), "turn_in"); log(D(16, 2), "post"); log(D(16, 5), "turn_out")
        _NOW = D(17)
        cmd_begin(args(id="示例需求", phase="qa", round="第2问", run_id="", actor="", note="", artifact="", dir=""))
        ev = [json.loads(x) for x in (tmp / "out" / "示例需求 11.30_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("自动收口·endKind", ev[-2].get("endKind"), "auto")
        eq("自动收口·净耗时（只算到 16:05）", ev[-2]["net_ms"], 5 * 60 * 1000)
        _NOW = D(17, 3)
        log(D(17), "turn_in"); log(D(17, 1), "post"); log(D(17, 2), "turn_out")
        cmd_end(args(id="示例需求", phase="qa", artifact=art("理解说明.md"), evidence="闭环表第2项",
                     round="", run_id="", actor="", note="", dir=""))
        ev = [json.loads(x) for x in (tmp / "out" / "示例需求 11.30_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("第2问·净耗时（回合 17:00~17:02；窗口外的子代理不计入来源）", (ev[-1]["net_ms"], set(ev[-1]["sources"].split("＋"))),
           (2 * 60 * 1000, {"回合起止", "工具时刻"}))
        # 嵌套扣除：保真门开在准备段之内，准备段净耗时须扣掉它
        _NOW = D(19)
        cmd_begin(args(id="示例需求", phase="prep", round="", run_id="", actor="", note="", artifact="", dir=""))
        log(D(19), "turn_in"); log(D(19, 1), "post"); log(D(19, 10), "turn_out")
        _NOW = D(19, 10)
        cmd_begin(args(id="示例需求", phase="specgate", round="", run_id="", actor="", note="", artifact="", dir=""))
        log(D(19, 10), "turn_in"); log(D(19, 15), "turn_out")
        _NOW = D(19, 15)
        cmd_end(args(id="示例需求", phase="specgate", artifact=art("保真报告.md"), evidence="红清单清零",
                     round="", run_id="", actor="", note="", dir=""))
        _NOW = D(19, 16)
        cmd_end(args(id="示例需求", phase="prep", artifact=art("specs.json"), evidence="阶段〇双绿",
                     round="", run_id="", actor="", note="", dir=""))
        ev = [json.loads(x) for x in (tmp / "out" / "示例需求 11.30_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("嵌套扣除·准备段净耗时（证据 19:00~19:15 共 15 分钟 − 保真门 5 分钟）", ev[-1]["net_ms"], 10 * 60 * 1000)
        eq("嵌套扣除·保真门自身净耗时", ev[-2]["net_ms"], 5 * 60 * 1000)
        # 段内只有孤立一次工具调用＝至少 1 秒（有底账就按净耗时，宁小勿大）
        _NOW = D(21)
        cmd_begin(args(id="示例需求", phase="qa", round="第3问", run_id="", actor="", note="", artifact="", dir=""))
        log(D(21, 0, 30), "post")
        _NOW = D(21, 2)
        cmd_end(args(id="示例需求", phase="qa", artifact=art("理解说明.md"), evidence="闭环表第3项",
                     round="", run_id="", actor="", note="", dir=""))
        ev = [json.loads(x) for x in (tmp / "out" / "示例需求 11.30_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("孤立一次工具调用·至少 1 秒", ev[-1]["net_ms"], 1000)
        # 段内没有任何底账（比如整段是一次长命令，或等答复期间没操作）→ 如实标 unknown，不拿墙钟把等待算进去
        _NOW = D(22)
        cmd_begin(args(id="示例需求", phase="challenge", round="质疑轮1", run_id="", actor="", note="", artifact="", dir=""))
        _NOW = D(23)
        cmd_end(args(id="示例需求", phase="challenge", artifact=art("违例清单.md"), evidence="违例清单 K 条",
                     round="", run_id="", actor="", note="", dir=""))
        ev = [json.loads(x) for x in (tmp / "out" / "示例需求 11.30_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("段内无底账·标 unknown 不按墙钟", (ev[-1]["duration_kind"], ev[-1].get("endKind"), ev[-1].get("net_ms")),
           ("unknown", "nodata", None))
        # 宿主完全没有底账设施（拿不到会话标识）→ 才按墙钟计
        os.environ.pop("ZCODE_SESSION_ID", None)
        _NOW = D(23)
        cmd_begin(args(id="示例需求", phase="deliver", round="", run_id="", actor="", note="", artifact="", dir=""))
        _NOW = D(23, 5)
        cmd_end(args(id="示例需求", phase="deliver", artifact=art("册.xlsx"), evidence="三格式差异=0",
                     round="", run_id="", actor="", note="", dir=""))
        os.environ["ZCODE_SESSION_ID"] = sid_full
        ev = [json.loads(x) for x in (tmp / "out" / "示例需求 11.30_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("宿主无底账设施·按墙钟", (ev[-1]["duration_kind"], ev[-1]["net_ms"]), ("wall", 5 * 60 * 1000))
        # status：必经段缺计时 → 红；申报后 → 绿
        _NOW = D(18)
        rc = cmd_status(args(id="示例需求", upto="run", dir=""))
        eq("status·缺必经段时退出码", rc, 1)
        cmd_miss(args(id="示例需求", phase="locate,qa,challenge,deliver,prep", reason="自测：生效前已完成", actor="", dir=""))
        rc = cmd_status(args(id="示例需求", upto="run", dir=""))
        eq("status·申报后退出码", rc, 0)
        # 质检机检（独立检查器）对工具产出必绿；返工回路（答疑首现在生成之后）只提示不判红
        p = tmp / "out" / "示例需求 11.30_timeline.jsonl"
        import contextlib
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = timeline_check.check(str(p))
        eq("timeline_check·机检绿", rc, 0)
        eq("timeline_check·先后序只提示", "⚠ 阶段首现序" in buf.getvalue(), True)
        md = (tmp / "out" / "示例需求 11.30_timeline.md").read_text(encoding="utf-8")
        eq("时间线 md·已生成", "分阶段汇总" in md and "示例-R1" in md, True)
        # ⑧ 生成侧前后对比（规范第十六）：按 round 分组、降幅、缺轮=红、条数缩水=黄
        cdir = tmp / "cmp"
        cdir.mkdir()
        cid = "对比示例"
        cf = cdir / (cid + SUF + ".jsonl")

        def pair(ph, rnd, t0, t1, mins):
            for ev, t in (("start", t0), ("end", t1)):
                r = {"timeline_id": cid, "phase": ph, "label": PNAME[ph], "event": ph + "_" + ev,
                     "ts": fmt_dt(t), "duration_kind": "net", "actor": "selftest", "round": rnd,
                     "artifact": "示例产物/对比.md", "evidence": "selftest"}
                if ev == "end":
                    r.update({"net_ms": mins * 60000, "agent_ms": mins * 60000})
                append_row(cf, r)
        for ph, mins, (h0, m0), (h1, m1) in (("locate", 60, (9, 0), (10, 0)), ("qa", 120, (10, 0), (12, 0)),
                                             ("generate", 200, (12, 0), (15, 20)), ("challenge", 300, (15, 20), (20, 20)),
                                             ("deliver", 20, (20, 20), (20, 40))):
            pair(ph, "基线", D(h0, m0), D(h1, m1), mins)
        for ph, mins, (h0, m0), (h1, m1) in (("locate", 40, (9, 0), (9, 40)), ("qa", 80, (9, 40), (11, 0)),
                                             ("generate", 140, (11, 0), (13, 20)), ("challenge", 200, (13, 20), (16, 40)),
                                             ("deliver", 15, (16, 40), (16, 55))):
            pair(ph, "优化后", D(h0, m0), D(h1, m1), mins)

        def cbox(**kw):
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = cmd_compare(args(id=cid, actor="", dir=str(cdir), **kw))
            return rc, buf.getvalue()
        rc, out = cbox(base="基线", after="优化后", tcs_base=45, tcs_after=50, target=30)
        eq("compare·合计 700→475 段内降幅 32.1% 且两轮齐→绿", (rc, "32.1%" in out), (0, True))
        eq("compare·三段齐出", all(k in out for k in ("采集段", "生成段", "复核交付段")), True)
        eq("compare·达标判定", "→ 达标" in out, True)
        eq("compare·单耗归一化（933.3→570.0 秒/条）", ("933.3" in out and "570.0" in out), True)
        eq("compare·缺优化后轮→红", cbox(base="基线", after="优化后99", tcs_base=0, tcs_after=0, target=0)[0], 2)
        rc, out = cbox(base="基线", after="优化后", tcs_base=45, tcs_after=40, target=0)
        eq("compare·条数缩水→黄且提示", (rc, "靠删用例换提速" in out), (1, True))
        # ⑨ 组合标签（§十六.3 v1.8）：子轮段「基线·第1问」按「基线·」前缀归入基线轮；拼写不符仍红
        cdir2 = tmp / "cmp2"
        cdir2.mkdir()
        cid2 = "对比子轮"
        cf2 = cdir2 / (cid2 + SUF + ".jsonl")

        def pair2(ph, rnd, t0, t1, mins):
            for ev, t in (("start", t0), ("end", t1)):
                r = {"timeline_id": cid2, "phase": ph, "label": PNAME[ph], "event": ph + "_" + ev,
                     "ts": fmt_dt(t), "duration_kind": "net", "actor": "selftest", "round": rnd,
                     "artifact": "示例产物/对比.md", "evidence": "selftest"}
                if ev == "end":
                    r.update({"net_ms": mins * 60000, "agent_ms": mins * 60000})
                append_row(cf2, r)
        pair2("qa", "基线·第1问", D(9, 0), D(9, 40), 40)
        pair2("qa", "基线·第2问", D(9, 40), D(10, 20), 40)
        pair2("generate", "基线", D(10, 20), D(11, 0), 40)
        pair2("qa", "优化后·第1问", D(9, 0), D(9, 30), 30)
        pair2("generate", "优化后", D(9, 30), D(10, 0), 30)

        def cbox2(**kw):
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = cmd_compare(args(id=cid2, actor="", dir=str(cdir2), **kw))
            return rc, buf.getvalue()
        rc, out = cbox2(base="基线", after="优化后", tcs_base=0, tcs_after=0, target=0)
        eq("compare·组合标签归轮（基线·第N问 合入采集段 80 分，合计降 50%）",
           (rc, "1小时20分0秒" in out and "50.0%" in out), (0, True))
        eq("compare·拼写不符（基线轮）→红",
           cbox2(base="基线轮", after="优化后", tcs_base=0, tcs_after=0, target=0)[0], 2)

        # 闸 A：0 秒假段拒收（begin/end 同命令）
        _NOW = D(23, 30)
        cmd_begin(args(id="示例需求", phase="qa", round="闸A", run_id="", actor="", note="", artifact="", dir=""))
        rc = cmd_end(args(id="示例需求", phase="qa", round="闸A", artifact=art("x.md"), evidence="闸A",
                          run_id="", actor="", note="", dir=""))
        eq("闸A·0秒假段拒收", rc, 2)
        rc = cmd_end(args(id="示例需求", phase="qa", round="闸A", artifact=art("x.md"), evidence="闸A",
                          run_id="", actor="", note="", dir="", force_short=True))
        eq("闸A·--force-short 放行", rc, 0)
        # 闸 C：子轮次对账
        eq("闸C·缺子轮→红", cmd_status(args(id="示例需求", upto="", dir="", expect_rounds="闸A,不存在的子轮")), 1)
        eq("闸C·子轮齐→绿", cmd_status(args(id="示例需求", upto="", dir="", expect_rounds="闸A")), 0)

        # ── v1.12（2026-12-18）────────────────────────────────
        def pr(f, tid, ph, rnd, t0, t1, mins):
            for ev, t in (("start", t0), ("end", t1)):
                r = {"timeline_id": tid, "phase": ph, "label": PNAME[ph], "event": ph + "_" + ev,
                     "ts": fmt_dt(t), "duration_kind": "net", "actor": "selftest", "round": rnd,
                     "artifact": "a", "evidence": "e"}
                if ev == "end":
                    r.update({"net_ms": mins * 60000, "agent_ms": mins * 60000})
                append_row(f, r)

        # ⑩ 段不重叠：回吸后的起点被上一段收口时刻顶住
        ndir = tmp / "new"
        _NOW = D(8)
        cmd_begin(args(id="不重叠示例", phase="generate", round="", run_id="", actor="", note="", artifact="", dir=str(ndir)))
        log(D(8), "turn_in"); log(D(8, 1), "post"); log(D(8, 2), "turn_out")
        _NOW = D(8, 5)
        cmd_end(args(id="不重叠示例", phase="generate", artifact=art("叠前.md"), evidence="e",
                     round="", run_id="", actor="", note="", dir=str(ndir)))
        log(D(8, 4), "turn_in")                     # 本回合早于上一段收口（8:05）开始
        _NOW = D(8, 10)
        cmd_begin(args(id="不重叠示例", phase="qa", round="", run_id="", actor="", note="", artifact="", dir=str(ndir)))
        _NOW = D(8, 12)
        cmd_end(args(id="不重叠示例", phase="qa", artifact=art("叠后.md"), evidence="e",
                     round="", run_id="", actor="", note="", dir=str(ndir)))
        ev = [json.loads(x) for x in (ndir / "不重叠示例_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("段不重叠·begin 起点不早于上一段收口",
           [r["ts"] for r in ev if r["event"] == "qa_start"][-1], fmt_dt(D(8, 5)))

        # ⑪ 合计取区间并集：summarize / report md / status 告警 / compare 跨阶段重叠
        sdir = tmp / "union"
        sdir.mkdir()
        sid_sum = "并集摘要"
        pr(sdir / (sid_sum + SUF + ".jsonl"), sid_sum, "qa", "基线", D(9), D(9, 10), 10)
        pr(sdir / (sid_sum + SUF + ".jsonl"), sid_sum, "qa", "基线·第2问", D(9, 5), D(9, 15), 10)
        dsum = segments(read_rows(sdir / (sid_sum + SUF + ".jsonl")))
        qa = summarize(dsum)["qa"]
        eq("并集合计·qa 两段各 10 分叠 5 分 → 合计 15 分、重叠 5 分",
           (qa["ms"], qa["overlap_ms"]), (15 * 60000, 5 * 60000))
        eq("并集合计·net=0 的段不参与重叠",
           union_totals([(D(9), D(9, 10), 600000), (D(9), D(9, 10), 0)]), (600000, 0))
        mdsum = build_md(sid_sum, dsum, D(9, 20))
        eq("并集合计·report md 分阶段汇总含「重叠」列", ("| 耗时 | 重叠 |" in mdsum and "5分0秒" in mdsum,), (True,))
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc_st = cmd_status(args(id=sid_sum, upto="", dir=str(sdir)))
        eq("并集合计·status 重叠段对打印 [WARN] 重叠 且退出码不变",
           (rc_st, "[WARN] 重叠" in buf.getvalue()), (0, True))
        udir = tmp / "union2"
        udir.mkdir()
        cid3 = "并集对比"
        pr(udir / (cid3 + SUF + ".jsonl"), cid3, "challenge", "基线", D(8), D(8, 10), 10)
        pr(udir / (cid3 + SUF + ".jsonl"), cid3, "deliver", "基线", D(8, 10), D(8, 20), 10)
        pr(udir / (cid3 + SUF + ".jsonl"), cid3, "challenge", "优化后", D(9), D(9, 10), 10)
        pr(udir / (cid3 + SUF + ".jsonl"), cid3, "deliver", "优化后", D(9, 8), D(9, 20), 12)   # 与质疑段叠 2 分
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = cmd_compare(args(id=cid3, actor="", dir=str(udir), base="基线", after="优化后",
                                  tcs_base=0, tcs_after=0, target=0))
        out = buf.getvalue()
        eq("并集合计·compare 复核交付段 22→20 分且 overlap 显示 2 分",
           (rc, "| 复核交付段 | 2 | 20分0秒 | 2 | 20分0秒 |" in out, "2分0秒" in out), (0, True, True))

        # ⑫ 子代理归属：早于段起点−60s 的宽区间丢弃；--children-file 显式登记不受限且含活跃
        cdb = tmp / "opencode.db"
        con = sqlite3.connect(str(cdb))
        con.execute("create table session_v2(id text, title text, parent_id text, time_created integer, time_updated integer)")
        con.execute("insert into session_v2 values(?,?,?,?,?)",
                    ("ses_selftest_child1", "检查员A", None, int(D(5).timestamp() * 1000), int(D(7, 20).timestamp() * 1000)))
        con.execute("insert into session_v2 values(?,?,?,?,?)",
                    ("ses_selftest_child2", "检查员B", None, int(D(7, 5).timestamp() * 1000), int(D(7, 9).timestamp() * 1000)))
        con.commit(); con.close()
        os.environ["OPENCODE_DB"] = str(cdb)
        sub("wide", "2026-11-24T21:30:00.000Z", "2026-11-25T00:00:00.000Z")       # 05:30~08:00 包装区间
        with io.open(str(act / "agent_activity.jsonl"), "a", encoding="utf-8", newline="\n") as f:
            for ts, evv in ((D(7, 10), "turn_in"), (D(7, 12), "post"), (D(7, 15), "turn_out"), (D(7, 25), "post")):
                f.write(json.dumps({"ts": fmt_dt(ts), "event": evv, "tool": "Bash", "fp": "",
                                    "sid": "ses_selftest_chi"}, ensure_ascii=False) + "\n")
        cfile = tmp / "children.jsonl"
        cfile.write_text("\n".join([
            json.dumps({"sid": "ses_selftest_child1", "title": "检查员A", "round": "", "role": "A", "ts": fmt_dt(D(7))}),
            json.dumps({"sid": "ses_selftest_child2", "title": "检查员B", "round": "其他轮", "role": "B", "ts": fmt_dt(D(7))}),
        ]) + "\n", encoding="utf-8")
        kdir = tmp / "kids"
        _NOW = D(7)
        cmd_begin(args(id="子代理登记", phase="generate", round="当前轮", run_id="", actor="", note="", artifact="", dir=str(kdir)))
        _NOW = D(7, 30)
        cmd_end(args(id="子代理登记", phase="generate", artifact=art("子代.md"), evidence="e",
                     round="", run_id="", actor="", note="", dir=str(kdir), children_file=[str(cfile)]))
        ev = [json.loads(x) for x in (kdir / "子代理登记_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("子代理归属·宽区间丢弃＋显式会话裁窗并计活跃",
           (ev[-1]["net_ms"], ev[-1]["active_ms"]), (1201 * 1000, 2000))
        eq("子代理归属·来源含子代理/回合/工具",
           {"子代理", "回合起止", "工具时刻"} <= set(ev[-1]["sources"].split("＋")), True)

        # ⑬ compare 跨 id：--base-id/--after-id 分别加载两条时间线
        xdir = tmp / "xid"
        xdir.mkdir()
        pr(xdir / ("跨id基线" + SUF + ".jsonl"), "跨id基线", "qa", "基线", D(10), D(10, 10), 10)
        pr(xdir / ("跨id优化" + SUF + ".jsonl"), "跨id优化", "qa", "优化后", D(10), D(10, 7), 7)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = cmd_compare(args(id="", actor="", dir=str(xdir), base="基线", after="优化后",
                                  base_id="跨id基线", after_id="跨id优化", tcs_base=0, tcs_after=0, target=0))
        out = buf.getvalue()
        eq("compare 跨 id·出表 10→7 分降 30%",
           (rc, "30.0%" in out, "跨id基线 → 跨id优化" in out), (0, True, True))

        # ⑭ 伪回合：无工具行的孤立 turn_out 不造区间
        sp5, _o5, _m5 = turn_spans([(D(9), "turn_out"), (D(9, 5), "turn_out"),
                                    (D(9, 10), "turn_in"), (D(9, 20), "turn_out")])
        eq("伪回合·无工具行的孤立 turn_out 不造区间", sp5, [(D(9, 10), D(9, 20))])
        sp5b, _o5, _m5 = turn_spans([(D(9), "turn_out"), (D(9, 2), "post"), (D(9, 3), "turn_out")])
        eq("伪回合·其间有工具行的续跑 turn_out 仍成区间", sp5b, [(D(9), D(9, 3))])

        # ⑮ 结尾重复 token 折叠（只影响新 id；既有文件优先命中）
        eq("归同名·折叠 _二轮_二轮", norm_id("快运充值_12.24_优化后全量复跑_二轮_二轮"),
           "快运充值_12.24_优化后全量复跑_二轮")
        eq("resolve_id·新 id 折叠", resolve_id("新需求_二轮_二轮", tmp / "empty_dir")[0], "新需求_二轮")
        (tmp / "empty_dir").mkdir(exist_ok=True)
        (tmp / "empty_dir" / ("旧需求_二轮_二轮" + SUF + ".jsonl")).write_text("", encoding="utf-8")
        eq("resolve_id·既有文件优先命中", resolve_id("旧需求_二轮_二轮", tmp / "empty_dir")[0], "旧需求_二轮_二轮")

        # ⑯ end 收段校验：产出不存在退 1 不落盘；产出晚于收段/actor 越界只告警仍记录
        vdir = tmp / "endchk"
        _NOW = D(3)
        cmd_begin(args(id="产出校验", phase="generate", round="", run_id="", actor="usecase-generator", note="", artifact="", dir=str(vdir)))
        rc = cmd_end(args(id="产出校验", phase="generate", artifact=str(tmp / "nope.md"), evidence="e",
                          round="", run_id="", actor="", note="", dir=str(vdir)))
        ev = [json.loads(x) for x in (vdir / "产出校验_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("end·产出不存在退 1 且不落盘", (rc, len(ev)), (1, 1))
        late = tmp / "artifacts" / "late.md"
        late.write_text("x", encoding="utf-8")
        os.utime(str(late), (D(4).timestamp(), D(4).timestamp()))                 # 收段 now=3:30，产出 mtime 4:00
        _NOW = D(3, 30)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = cmd_end(args(id="产出校验", phase="generate", artifact=str(late), evidence="e",
                              round="", run_id="", actor="", note="", dir=str(vdir)))
        ev = [json.loads(x) for x in (vdir / "产出校验_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("end·产出晚于收段告警仍记录", (rc, "[RED] 产出晚于收段" in buf.getvalue(),
                                          "产出晚于收段" in (ev[-1].get("note") or "")), (0, True, True))
        _NOW = D(5)
        cmd_begin(args(id="产出校验", phase="prep", round="", run_id="", actor="", note="", artifact="", dir=str(vdir)))
        _NOW = D(5, 10)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = cmd_end(args(id="产出校验", phase="prep", artifact=art("prep.md"), evidence="e",
                              round="", run_id="", actor="usecase-generator", note="", dir=str(vdir)))
        ev = [json.loads(x) for x in (vdir / "产出校验_timeline.jsonl").read_text(encoding="utf-8").splitlines()]
        eq("end·actor 不在允许集合告警仍记录",
           (rc, "[WARN] actor" in buf.getvalue(), ev[-1]["actor"]), (0, True, "usecase-generator"))
    finally:
        for k, v in old.items():
            os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"[{'GREEN' if ok else 'RED'}] timeline_mark selftest {'全过' if ok else '有失败项'}")
    return 0 if ok else 1


def main(argv=None):
    global _NOW
    if argv is None:
        argv = sys.argv[1:]
    if argv == ["selftest"]:                        # 兼容 `timeline_mark.py selftest` 写法（与 --selftest 等价）
        argv = ["--selftest"]
    ap = argparse.ArgumentParser(description="阶段计时打点与时间线汇总（计时与时间线规范 v1.12）")
    ap.add_argument("--selftest", action="store_true", help="内置自测")
    ap.add_argument("--now", help=argparse.SUPPRESS)            # 自测/演练用：注入时钟
    sub = ap.add_subparsers(dest="cmd")
    for name in ("begin", "end", "miss", "status", "report", "compare"):
        p = sub.add_parser(name)
        p.add_argument("--id", required=name != "compare",
                       help="册名（流水线台账里的需求名，各阶段沿用同名）" if name != "compare"
                       else "册名（同册前后对比用；跨册名改用 --base-id/--after-id）")
        p.add_argument("--dir", default="", help="覆盖时间线目录（默认 {paths.用例文件}/计时）")
        p.add_argument("--actor", default="", help="技能名（写入 actor）")
        if name in ("begin", "end", "miss"):
            p.add_argument("--phase", required=True, help="阶段码（多个用逗号分隔，仅 miss）；码表见 phases")
        if name in ("begin", "end"):
            p.add_argument("--round", default="", help="轮次/回合标签：第3问 / 质疑轮2 / 仓内-R7")
            p.add_argument("--run-id", default="", help="执行轮号（与账本 run_start 行一致）")
            p.add_argument("--note", default="", help="备注（中途停机写原因）")
        if name == "begin":
            p.add_argument("--artifact", default="", help="预期产出（可省）")
        if name == "end":
            p.add_argument("--artifact", required=True, help="产出物绝对路径")
            p.add_argument("--evidence", required=True, help="证据定位（文件内章节/校验输出/条数等）")
            p.add_argument("--children-file", action="append", default=[],
                           help="显式子会话登记（每行 JSON：sid/title/round/role/ts；可多次给出；round 与当前轮不同则跳过）")
            p.add_argument("--force-short", action="store_true",
                           help="允许落盘 <3 秒且无底账的段（默认拒收，防 begin/end 同命令假段）")
        if name == "miss":
            p.add_argument("--reason", required=True, help="漏记或未计时的原因")
        if name == "status":
            p.add_argument("--upto", default="", help="验门：此阶段码之前的必经段须已计时或已申报")
            p.add_argument("--expect-rounds", default="",
                           help="子轮次对账（逗号分隔，如 基线·清单编制,基线·清单回填）：缺一个即红")
        if name == "report":
            p.add_argument("--force", action="store_true", help="允许覆盖成更薄的表（先探源再用）")
        if name == "compare":
            p.add_argument("--base", required=True, help='基线轮次标签（约定 "基线"）')
            p.add_argument("--after", required=True, help='优化后轮次标签（约定 "优化后"；复跑 "优化后2"…）')
            p.add_argument("--base-id", default="", help="基线轮所在时间线 id（跨册名对比；缺省用 --id）")
            p.add_argument("--after-id", default="", help="优化后轮所在时间线 id（跨册名对比；缺省用 --id）")
            p.add_argument("--tcs-base", type=int, default=0, help="基线轮成册 TC 条数（归一化用）")
            p.add_argument("--tcs-after", type=int, default=0, help="优化后轮成册 TC 条数（归一化用）")
            p.add_argument("--target", type=float, default=0.0, help="达标线百分比（如 30）；缺省不判达标")
    p = sub.add_parser("phases")
    a = ap.parse_args(argv)
    if session_id().startswith("sess_subagent_") and a.cmd in ("begin", "end", "miss"):
        # 钩子在子代理内不触发、子代理时长由工具读宿主元数据自动计入——打点只由主会话统一做，防重复
        print("[i] 当前在子代理内：计时由主会话统一打点（子代理运行时长工具自动计入），本命令不落盘")
        return 0
    if getattr(a, "now", None):
        _NOW = parse_ts(a.now)
    if a.selftest:
        return selftest()
    if getattr(a, "upto", "") and a.upto not in PINDEX:
        print(f"[RED] --upto 阶段码非法：{a.upto}（合法码见 phases）")
        return 2
    if getattr(a, "phase", "") and (a.cmd != "miss" or "," not in a.phase) and a.phase not in PINDEX:
        print(f"[RED] 阶段码非法：{a.phase}（合法码见 phases）")
        return 2
    return {"begin": cmd_begin, "end": cmd_end, "miss": cmd_miss, "status": cmd_status,
            "report": cmd_report, "compare": cmd_compare, "phases": cmd_phases}.get(a.cmd, lambda _a: ap.print_help() or 2)(a)


if __name__ == "__main__":
    sys.exit(main())
