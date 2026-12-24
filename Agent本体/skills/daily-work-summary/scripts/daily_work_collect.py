#!/usr/bin/env python3
"""Collect read-only daily work evidence for the daily-work-summary skill.

Scans the ZCodetest workspace for a target date and prints a compact Markdown
digest (events, execution ledgers, modified docs, agent activity) to stdout.
It never writes or changes any file.
"""
import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

TZ = timezone(timedelta(hours=8))
SKIP_PARTS = {'.git', 'node_modules', '__pycache__', '历史版本', '_snap', '_归档区', '.workbuddy'}
DOC_EXT = {'.md', '.xlsx', '.zip', '.csv'}
HIGH_SIGNAL_NAMES = ('报告', '清单', '纪要', '进展', '汇总', '台账', '流水册', '证书', 'README')
MAX_LINES = 260


def configure_stdout():
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding='utf-8')
        except Exception:
            pass


def resolve_date(value):
    now = datetime.now(TZ).date()
    if not value or value in ('today', '今天'):
        return now
    if value in ('yesterday', '昨天'):
        return now - timedelta(days=1)
    return datetime.strptime(value, '%Y-%m-%d').date()


def parse_ts(value):
    if value is None:
        return None
    if isinstance(value, (int, float)):
        try:
            sec = value / 1000 if value > 1e11 else value
            return datetime.fromtimestamp(sec, TZ)
        except Exception:
            return None
    text = str(value).strip()
    if not text:
        return None
    if text.endswith('Z'):
        text = text[:-1] + '+00:00'
    try:
        dt = datetime.fromisoformat(text)
    except Exception:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=TZ)
    return dt.astimezone(TZ)


def read_text(path):
    try:
        return path.read_text(encoding='utf-8', errors='ignore')
    except Exception:
        return ''


def clean_line(text, limit=240):
    text = re.sub(r'\s+', ' ', text.strip())
    return text if len(text) <= limit else text[:limit].rstrip() + ' …'


def skipped(path):
    return any(part in SKIP_PARTS or part.startswith('.chrome-cdp') or 'backup' in part.lower() for part in Path(path).parts)


def walk_files(base, max_depth=3):
    base = Path(base)
    if not base.exists():
        return
    base_depth = len(base.parts)
    for dirpath, dirnames, filenames in os.walk(base):
        cur = Path(dirpath)
        if skipped(cur):
            dirnames[:] = []
            continue
        depth = len(cur.parts) - base_depth
        if depth >= max_depth:
            dirnames[:] = []
        dirnames[:] = [d for d in dirnames if not skipped(cur / d)]
        for name in filenames:
            yield cur / name


def section_scan_events(root, date_str):
    lines = ['## 流水册与台账事件（只读摘录）']
    ledger = root / '需求流水线台账_v1.md'
    if ledger.exists():
        hits = [clean_line(x) for x in read_text(ledger).splitlines() if date_str in x]
        lines.append(f'### 需求流水线台账_v1.md（{len(hits)} 行命中）')
        for hit in hits[:20]:
            lines.append(f'- {hit}')
    runbook_dir = root / '需求用例库' / '用例文件' / '流水册'
    entries = []
    if runbook_dir.exists():
        for path in sorted(runbook_dir.glob('*.md')):
            text = read_text(path)
            for raw in text.splitlines():
                if date_str not in raw:
                    continue
                m = re.search(re.escape(date_str) + r'[ T](\d{1,2}:\d{2})', raw)
                hhmm = m.group(1).rjust(5, '0') if m else ''
                normalized = re.sub(r'\s*\|\s*', ' ｜ ', raw.strip()).strip('｜ ')
                entries.append((hhmm or '99:99', path.name, clean_line(normalized, 260)))
    entries.sort(key=lambda item: (item[0], item[1]))
    lines.append(f'### 各需求流水册（{len(entries)} 行命中，按时间升序，最多列 60 条）')
    seen = set()
    shown = 0
    for hhmm, name, text in entries:
        key = (hhmm, text[:120])
        if key in seen:
            continue
        seen.add(key)
        prefix = hhmm if hhmm != '99:99' else '时间未标'
        lines.append(f'- [{prefix}] {name}: {text}')
        shown += 1
        if shown >= 60:
            break
    return lines


def section_execution_ledgers(root, date_str, target_date):
    lines = ['## 执行账本/时间线底账（按时间戳折算北京时间）']
    base = root / '需求用例库' / '用例文件'
    if not base.exists():
        return lines + ['- 目录不存在']
    rows_out = []
    timeline_out = []
    for dirpath, dirnames, filenames in os.walk(base):
        cur = Path(dirpath)
        if skipped(cur):
            dirnames[:] = []
            continue
        dirnames[:] = [d for d in dirnames if not skipped(cur / d)]
        for name in filenames:
            if not name.endswith('.jsonl'):
                continue
            low = name.lower()
            if any(x in low for x in ('probe', 'template', '_cases')):
                continue
            path = cur / name
            try:
                if path.stat().st_size > 20 * 1024 * 1024:
                    continue
            except OSError:
                continue
            counts = 0
            statuses = Counter()
            tc_samples = []
            times = []
            local_dates = Counter()
            raw = read_text(path)
            for line in raw.splitlines():
                if date_str not in line and 'T' not in line:
                    continue
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                if not isinstance(row, dict):
                    continue
                ts_value = None
                for key in ('ts', 'time', 'timestamp', 'start', 'end'):
                    if key in row and row.get(key) not in (None, ''):
                        ts_value = row.get(key)
                        break
                dt = parse_ts(ts_value)
                if not dt:
                    continue
                local_dates[dt.date().isoformat()] += 1
                if dt.date() != target_date:
                    continue
                counts += 1
                times.append(dt.strftime('%H:%M'))
                for skey in ('status', 'result', '判定', '结论', 'judgment', 'verdict'):
                    if row.get(skey) not in (None, ''):
                        statuses[str(row.get(skey))] += 1
                        break
                tc = None
                for tkey in ('tc', 'tc_id', 'id'):
                    if row.get(tkey) not in (None, ''):
                        tc = str(row.get(tkey))
                        break
                if tc and tc not in tc_samples and len(tc_samples) < 6:
                    tc_samples.append(tc)
            if counts:
                rel = str(path.relative_to(root)).replace('\\', '/')
                item = (rel, counts, min(times), max(times), statuses, tc_samples)
                if '计时' in rel or name.endswith('_timeline.jsonl'):
                    timeline_out.append(item)
                else:
                    rows_out.append(item)
    rows_out.sort(key=lambda x: (-x[1], x[0]))
    lines.append(f'### 执行账本命中（{len(rows_out)} 个文件）')
    for rel, counts, tmin, tmax, statuses, samples in rows_out[:40]:
        stat_text = '、'.join(f'{k}={v}' for k, v in statuses.most_common(8)) or '无状态字段'
        sample_text = f'；示例 {",".join(samples)}' if samples else ''
        lines.append(f'- {rel}：{counts} 行，{tmin}–{tmax}（本时区），{stat_text}{sample_text}')
    if timeline_out:
        lines.append(f'### 计时时间线底账命中（{len(timeline_out)} 个文件）')
        for rel, counts, tmin, tmax, statuses, samples in sorted(timeline_out)[:20]:
            lines.append(f'- {rel}：{counts} 条事件，{tmin}–{tmax}（net 原值以底账字段为准）')
    return lines


def section_modified_docs(root, target_date):
    lines = ['## 当日修改的高信号文档（mtime，时间仅可作“约 HH:MM”参考）']
    roots = [
        root / '需求用例库' / '用例文件',
        root / '需求用例库' / '临时文件',
        root / 'AiTest',
        root / '测试任务',
    ]
    docs = []
    dir_counts = defaultdict(int)
    dir_times = defaultdict(list)
    for base in roots:
        if not base.exists():
            continue
        for path in walk_files(base, max_depth=3):
            try:
                st = path.stat()
            except OSError:
                continue
            dt = datetime.fromtimestamp(st.st_mtime, TZ)
            if dt.date() != target_date:
                continue
            rel = str(path.relative_to(root)).replace('\\', '/')
            if skipped(rel):
                continue
            parent = '/'.join(rel.split('/')[:3])
            dir_counts[parent] += 1
            dir_times[parent].append(dt.strftime('%H:%M'))
            name = path.name
            if '/files/' in rel:
                continue
            if path.suffix.lower() in DOC_EXT or any(k in name for k in HIGH_SIGNAL_NAMES):
                docs.append((dt.strftime('%H:%M'), rel, st.st_size))
    docs.sort()
    lines.append(f'### 高信号文档（{len(docs)} 个，按 mtime 升序，最多列 35 个）')
    for hhmm, rel, size in docs[:35]:
        lines.append(f'- {hhmm} {rel}（{size} B）')
    lines.append('### 活跃目录汇总（按文件数）')
    for parent, count in sorted(dir_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:15]:
        ts = sorted(dir_times[parent])
        lines.append(f'- {parent}：{count} 个文件，{ts[0]}–{ts[-1]}')
    return lines


def section_agent_activity(root, date_str):
    path = root / '.zcode' / 'agent_activity.jsonl'
    lines = ['## Agent 活动摘要（工具调用时刻，仅作时间线索）']
    if not path.exists():
        return lines + ['- .zcode/agent_activity.jsonl 不存在']
    sessions = {}
    total = 0
    for raw in read_text(path).splitlines():
        if date_str not in raw:
            continue
        try:
            row = json.loads(raw)
        except Exception:
            continue
        ts = row.get('ts', '')
        if not str(ts).startswith(date_str):
            continue
        dt = parse_ts(ts)
        if not dt or dt.date().isoformat() != date_str:
            continue
        total += 1
        sid = str(row.get('sid') or '未知')
        info = sessions.setdefault(sid, {'count': 0, 'min': dt, 'max': dt, 'tools': Counter()})
        info['count'] += 1
        info['min'] = min(info['min'], dt)
        info['max'] = max(info['max'], dt)
        if row.get('tool'):
            info['tools'][str(row.get('tool'))] += 1
    lines.append(f'- 当日事件 {total} 条，会话 {len(sessions)} 个（最多列 20 个；仅能说明该时段有工具活动）')
    ranked = sorted(sessions.items(), key=lambda kv: kv[1]['min'])[:20]
    for sid, info in ranked:
        tools = '、'.join(f'{k}×{v}' for k, v in info['tools'].most_common(2))
        lines.append(f'- {info["min"].strftime("%H:%M")}–{info["max"].strftime("%H:%M")} {sid[:16]}：{info["count"]} 次{("（" + tools + "）") if tools else ""}')
    return lines


def section_existing(out_dir, date_str):
    lines = ['## 目标目录现状']
    daily = out_dir / f'{date_str}_每日工作内容.md'
    lines.append(f'- 当日文档：{"存在 " + daily.as_posix() if daily.exists() else "不存在（需新建）"}')
    idx = out_dir / '00_每日工作内容索引.md'
    if idx.exists():
        hit = [clean_line(x, 240) for x in read_text(idx).splitlines() if date_str in x and x.strip().startswith('|')]
        lines.append(f'- 索引行：{hit[0] if hit else "无该日期行"}')
    else:
        lines.append('- 索引文件不存在')
    return lines


def section_inbox(out_dir, date_str):
    lines = ['## 随手记（_inbox，存在才读）']
    path = out_dir / '_inbox' / f'{date_str}.md'
    if not path.exists():
        return lines + ['- 无该日期 _inbox 文件']
    rows = [clean_line(x, 240) for x in read_text(path).splitlines() if x.strip() and not x.startswith('#')]
    lines.append(f'- 文件：{path.as_posix()}（{len(rows)} 条）')
    for row in rows[:40]:
        lines.append(f'- {row}')
    return lines


def section_target_carry(out_dir, date_str):
    lines = [f'## 目标日文档承接线索（{date_str} 六、明日及后续计划）']
    path = out_dir / f'{date_str}_每日工作内容.md'
    if not path.exists():
        return lines + ['- 目标日文档不存在']
    text = read_text(path)
    start = text.find('## 六、明日及后续计划')
    if start == -1:
        return lines + ['- 目标日文档无第六节']
    out = []
    for line in text[start:].splitlines()[1:]:
        if line.startswith('## '):
            break
        if line.strip():
            out.append(line.strip())
    if not out:
        return lines + ['- 第六节为空']
    return lines + out[:25]


def main():
    configure_stdout()
    parser = argparse.ArgumentParser(description='Collect daily work evidence (read-only).')
    parser.add_argument('--date', default='', help='YYYY-MM-DD, today, or yesterday (Asia/Shanghai; default today)')
    parser.add_argument('--root', default='D:/tester/ZCodetest')
    parser.add_argument('--out-dir', default='D:/tester/AI每日工作内容')
    args = parser.parse_args()
    target = resolve_date(args.date)
    date_str = target.isoformat()
    root = Path(args.root)
    out_dir = Path(args.out_dir)
    parts = [
        f'# 每日工作内容素材采集｜{date_str}',
        '',
        '> 只读摘要，供撰写当日文档取数；写文档前请对关键数字打开对应源文件复核。',
        '',
    ]
    parts += section_existing(out_dir, date_str) + ['']
    parts += section_inbox(out_dir, date_str) + ['']
    parts += section_target_carry(out_dir, date_str) + ['']
    parts += section_scan_events(root, date_str) + ['']
    parts += section_execution_ledgers(root, date_str, target) + ['']
    parts += section_modified_docs(root, target) + ['']
    parts += section_agent_activity(root, date_str) + ['']
    output = '\n'.join(parts)
    lines = output.splitlines()
    if len(lines) > MAX_LINES:
        lines = lines[:MAX_LINES] + [f'…（输出超过 {MAX_LINES} 行已截断，完整数据请按需读源文件）']
    print('\n'.join(lines))


if __name__ == '__main__':
    main()
