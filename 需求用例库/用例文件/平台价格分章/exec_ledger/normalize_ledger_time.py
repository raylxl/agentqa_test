#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
B10 台账时区/时序自洽整改工具

问题（复核结果_补漏R7.md G3/S7）：
  1. 时区基准混用：同一账本内 `2026-12-10T08:35:45.155Z` 与 `2026-12-10T16:30:49+08:00` 并存
  2. 占位时间戳：`09:4x` / `08:2x` / `2026-12-10T08:2x` 等非合法时间
  3. 同一 TC 多条判定无单调 seq，末次判定无法机械导出

整改策略（只增不改判定内容，仅规范时间字段）：
  - 全部 `at`/`ts` 字段统一转为 UTC ISO8601（`...Z`），保留原始值到 `at_raw`
  - 占位戳（含 x）→ `at` 置 null，`at_raw` 保留原文，并置 `at_placeholder: true`
  - 按 (tc_id, at) 排序后写入 `_seq`（单调递增整数），同 TC 末次 = 最大 _seq
  - 输出 `<原名>.normalized.jsonl` + `<原名>.normalized.json`，原文件不动（.bak 备份）

用法：
  python3 normalize_ledger_time.py --dry            # 只报告，不写文件
  python3 normalize_ledger_time.py --write          # 实际生成规范化文件
"""
import argparse
import io
import json
import os
import re
import shutil
import sys
from datetime import datetime, timezone, timedelta

LEDGER_DIR = os.path.dirname(os.path.abspath(__file__))
PLACEHOLDER = re.compile(r'\d{1,2}:\d{1,2}[xX]|[T ]\d{1,2}:\d{1,2}x')
CST = timezone(timedelta(hours=8))


def parse_any(s):
    """返回 (utc_iso_or_None, is_placeholder)"""
    if s is None or s == '':
        return None, False
    s = str(s).strip()
    if PLACEHOLDER.search(s):
        return None, True
    # 已经是 UTC ISO（Z 结尾且能被识别）→ 原样保留，避免 .155Z → .155000Z 这类无谓改写
    if s.endswith('Z'):
        for fmt in ('%Y-%m-%dT%H:%M:%S.%fZ', '%Y-%m-%dT%H:%M:%SZ'):
            try:
                datetime.strptime(s, fmt)
                return s, False          # 合法 UTC，原样返回
            except ValueError:
                continue
    # 带偏移 → 转 UTC
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=CST)
        iso = dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S')
        if dt.microsecond:
            iso += '.%03d' % (dt.microsecond // 1000)
        return iso + 'Z', False
    except ValueError:
        pass
    return None, False


def normalize_record(d):
    """返回 (new_dict, changed_flags)"""
    flags = []
    for k in ('at', 'ts', 'run_start', 'run_end'):
        if k in d:
            raw = d[k]
            utc, ph = parse_any(raw)
            if raw is None:
                continue
            if ph:
                if d.get(k + '_raw') is None:
                    d[k + '_raw'] = raw
                d[k] = None
                d['at_placeholder'] = True
                flags.append(f'{k}: 占位戳 {raw}')
            elif utc and str(raw) != utc:
                if d.get(k + '_raw') is None:
                    d[k + '_raw'] = raw
                d[k] = utc
                flags.append(f'{k}: {raw} → {utc}')
    return d, flags


def process(path, write=False):
    """处理单个 jsonl 或 json"""
    name = os.path.basename(path)
    is_json_array = path.endswith('.json') and not path.endswith('.jsonl')
    recs = []
    try:
        if is_json_array:
            with io.open(path, encoding='utf-8') as f:
                data = json.load(f)
            if isinstance(data, list):
                recs = data
            elif isinstance(data, dict):
                # 有些账本是 {items: [...]} 或单对象
                recs = data.get('items') if isinstance(data.get('items'), list) else [data]
        else:
            with io.open(path, encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        recs.append(json.loads(line))
                    except json.JSONDecodeError:
                        continue
    except Exception as e:
        print(f'  ✗ {name}: 读取失败 {e}')
        return

    total = len(recs)
    ph_count = tz_count = 0
    details = []
    for r in recs:
        if not isinstance(r, dict):
            continue
        _, flags = normalize_record(r)
        for f_ in flags:
            if '占位戳' in f_:
                ph_count += 1
            else:
                tz_count += 1
        if flags:
            details.append({'tc': r.get('tc_id') or r.get('TC') or r.get('probe') or '?', 'flags': flags})

    # 单调 seq：**保持原始行序**，仅在每行写入递增 _seq（原始顺序即执行顺序，最可信）
    # 另给同一 TC 内部按时间可比的记录打 tc_seq，便于导出末次
    valid = [r for r in recs if isinstance(r, dict)]
    for i, r in enumerate(valid, 1):
        r['_seq'] = i
    # 同 TC 末次导出辅助：tc_seq 按 (tc, at) 排序后编号
    by_tc = {}
    for r in valid:
        t = str(r.get('tc_id') or r.get('TC') or '')
        by_tc.setdefault(t, []).append(r)
    for t, arr in by_tc.items():
        arr_sorted = sorted(arr, key=lambda x: (x.get('at') or x.get('ts') or '', x.get('_seq', 0)))
        for j, r in enumerate(arr_sorted, 1):
            r['tc_seq'] = j

    print(f'  {name}: {total} 条 | 占位戳 {ph_count} 处 | 时区改写 {tz_count} 处')
    if details[:5]:
        for d in details[:5]:
            print(f'     - {d["tc"]}: {"; ".join(d["flags"])}')
        if len(details) > 5:
            print(f'     ... 共 {len(details)} 条有改动')

    if write and (ph_count or tz_count):
        bak = path + '.bak.' + datetime.now().strftime('%Y%m%d_%H%M%S')
        shutil.copy2(path, bak)
        print(f'    备份 → {os.path.basename(bak)}')
        out = path + '.normalized'          # x.jsonl → x.jsonl.normalized，避免二次替换
        if is_json_array:
            with io.open(out, 'w', encoding='utf-8') as f:
                json.dump(valid, f, ensure_ascii=False, indent=2)
        else:
            with io.open(out, 'w', encoding='utf-8') as f:
                for r in valid:
                    f.write(json.dumps(r, ensure_ascii=False) + '\n')
        print(f'    输出 → {os.path.basename(out)}')
    return {'file': name, 'total': total, 'placeholder': ph_count, 'tz_rewritten': tz_count}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry', action='store_true', help='只报告不写')
    ap.add_argument('--write', action='store_true', help='实际生成规范化文件')
    ap.add_argument('--dir', default=LEDGER_DIR)
    args = ap.parse_args()

    if not args.dry and not args.write:
        args.dry = True

    print(f'=== B10 台账时间规范化（{"DRY-RUN" if args.dry else "WRITE"}）===')
    print(f'目录: {args.dir}\n')

    targets = []
    for fn in sorted(os.listdir(args.dir)):
        if not (fn.endswith('.jsonl') or fn.endswith('.json')):
            continue
        if '.normalized.' in fn or '.bak.' in fn:
            continue
        targets.append(os.path.join(args.dir, fn))

    summary = []
    for p in targets:
        s = process(p, write=args.write)
        if s:
            summary.append(s)

    print('\n=== 汇总 ===')
    tp = sum(s['placeholder'] for s in summary)
    tt = sum(s['tz_rewritten'] for s in summary)
    print(f'  文件 {len(summary)} 个 | 占位戳合计 {tp} 处 | 时区改写合计 {tt} 处')
    if args.dry:
        print('\n  （DRY-RUN，未写任何文件。加 --write 生成 .normalized.*）')
    else:
        print('\n  已生成 .normalized.* 文件，原文件已备份。')
        print('  ⚠ 后续执行需切换到 normalized 版本前，先人工核对判定内容未被改动。')


if __name__ == '__main__':
    main()
