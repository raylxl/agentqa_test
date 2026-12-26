"""review_groups.py — 待复核非 PASS 同类组分组器（2026-12-26 立；v1.17 稳定组号＋通道/首验建议＋索引表）

依据：用户拍板「先区分同类数据，按类型拆分需要复核的数据；同类第一条复核复测成功，
后面的直接先复测再给新结果，而不是同类也逐条复核」；正本＝《执行反馈闭环标准_v1》§16.9。

用法：
  python -X utf8 review_groups.py <账本1.jsonl> [<账本2.jsonl> ...]
  python -X utf8 review_groups.py <账本...> --tc TC-QP6-13
  python -X utf8 review_groups.py <账本...> --status BLOCKED --index
  python -X utf8 review_groups.py <账本...> --first TC-QP6-09 --json

口径：
  - 账本 append-only：同 TC 以文件内最后一条为准（与 report_sync 一致）；PASS/PASS(复测) 不算待复核。
  - 同类组键：BLOCKED 优先取解除条件/阻断原文里的前置依赖（PRE-xx 集合）；
    无前置依赖时取阻断类型＋解除条件原文；其余非 PASS 按终态归组。
  - 组号稳定：有前置依赖为 G-PRE-10+11 形式（成员变动不换号）；无前置依赖为 G-BLK-<6位哈希>；
    其余终态为 G-<终态>（如 G-FAIL）。
  - 每组附「建议验证通道」「建议首验条」（可用 --first 覆盖），供首验＋批量预复测选用；
    批量前必须做只读探针确认有现成等价样本（本工具不直接连库）。
  - --tc：若该条最新已 PASS（复测），回溯其最近一条非 PASS 行所属同类组，
    输出该组当前剩余待复核条（供首验通过后触发「同组B」批量预复测）。
"""
import argparse
import datetime
import hashlib
import io
import json
import re
import sys


def _ts_key(value):
    try:
        return datetime.datetime.fromisoformat(str(value).replace('Z', '+00:00')).timestamp()
    except Exception:
        return 0.0


_STATUS_ALIAS = {
    '通过': 'PASS', '失败': 'FAIL', '受阻': 'BLOCKED', '阻塞': 'BLOCKED',
    '挂起': 'SUSPEND', '待复验': 'SUSPEND', '观察': 'OBSERVE', '观察项': 'OBSERVE',
    '未执行': 'NOT_EXECUTED',
}


def _status(row):
    s = str(row.get('status') or row.get('verdict') or '').strip()
    raw = s
    s = re.split(r'[（(]', s)[0].strip().upper()
    return _STATUS_ALIAS.get(s, s), raw.upper().endswith(('复测)', '复测）'))


def _is_pass(status):
    return status.startswith('PASS')


def _can_batch(status):
    """适用「同类首验通过→其余批量预复测」的终态（环境/数据/前置类）。"""
    return status in ('BLOCKED', 'NOT_EXECUTED')


_RETEST_LETTER = {'BLOCKED': 'B', 'NOT_EXECUTED': 'A'}


def _prereqs(row):
    for field in ('unblock_condition', 'blocked_original', 'actual', 'why_env_not_defect'):
        text = str(row.get(field) or '')
        found = set()
        for m in re.finditer(r'PRE-(\d+(?:\s*[/、,，]\s*\d+)*)', text):
            for n in re.split(r'\s*[/、,，]\s*', m.group(1)):
                n = n.strip()
                if n:
                    found.add('PRE-%s' % n)
        if found:
            return sorted(found, key=lambda s: int(s.split('-', 1)[1]))
    return []


def _group_key(row):
    status = _status(row)[0]
    if status == 'BLOCKED':
        pres = _prereqs(row)
        if pres:
            return '前置 ' + '+'.join(pres)
        cond = str(row.get('unblock_condition') or row.get('why_env_not_defect')
                   or row.get('blocked_original') or row.get('actual') or '').strip()
        btype = str(row.get('blocked_type') or 'environment').strip()
        return '阻断·%s｜%s' % (btype, cond[:48] if cond else '未写解除条件')
    return '终态 ' + (status or 'UNKNOWN')


def _group_id(key):
    m = re.match(r'^前置\s+(PRE-.*)$', key)
    if m:
        nums = re.findall(r'PRE-(\d+)', m.group(1))
        return 'G-PRE-' + '+'.join(nums)
    if key.startswith('终态 '):
        return 'G-' + re.sub(r'[^A-Za-z0-9_+-]', '', key[3:].strip()) if key[3:].strip() else 'G-UNKNOWN'
    return 'G-BLK-' + hashlib.sha1(key.encode('utf-8')).hexdigest()[:6].upper()


def _title(row):
    return str(row.get('title') or row.get('name') or '').replace('\n', ' ').strip()


def _text_of(row):
    return ' '.join(str(row.get(k) or '') for k in (
        'title', 'name', 'steps', 'expected', 'actual', 'blocked_original',
        'unblock_condition', 'why_env_not_defect'))


_UI_HINTS = ('导出', '列序', '列头', '列宽', '列集', '按钮', '弹窗', '提示语', 'toast',
             '勾选', '复选框', '排序', '页面', '使用记录弹窗', '查看详情', '下拉框', '切换页签')
_DATA_HINTS = ('金额', '累计账单', '月账', '日账', '账单', '已完成货量', '未完成货量',
               '已完成单量', '未完成单量', '单量考核量', '考核量', '扣款状态', '结算状态',
               '落账', '复算', '考核金额', '补扣金额', '已扣金额')


def _channel_of(row):
    t = _text_of(row)
    has_ui = any(k in t for k in _UI_HINTS)
    has_data = any(k in t for k in _DATA_HINTS)
    if has_ui and has_data:
        return 'DB/API 数据态优先，UI 补验展示'
    if has_ui:
        return 'UI'
    if has_data:
        return 'DB/API 联查'
    return '只读探针确认'


def _suggest_channel(rows):
    counts = {}
    for _, r in rows:
        ch = _channel_of(r)
        counts[ch] = counts.get(ch, 0) + 1
    order = ('DB/API 数据态优先，UI 补验展示', 'DB/API 联查', 'UI', '只读探针确认')
    return max(counts, key=lambda k: (counts[k], -order.index(k) if k in order else -9))


def _suggest_first(rows, override=''):
    if override and any(tc == override for tc, _ in rows):
        return override, '指定（--first）'
    best_tc, best_score, best_reason = None, -1, ''
    for tc, r in rows:
        t = _text_of(r)
        exp = str(r.get('expected') or '')
        score, reasons = 0, []
        if any(k in t for k in ('金额', '累计', '月账', '日账', '已完成', '考核量', '单量')):
            score += 2
            reasons.append('数据态断言可等价直查')
        if not any(k in t for k in ('导出', '列序', '列头', '弹窗', '按钮', '排序', '勾选')):
            score += 1
        if 40 <= len(exp) <= 1200:
            score += 1
        if score > best_score or (score == best_score and (best_tc is None or tc < best_tc)):
            best_tc, best_score = tc, score
            best_reason = '、'.join(reasons) if reasons else '代表性优先（可 --first 覆盖）'
    return best_tc, best_reason


def _read_ledgers(paths):
    latest = {}
    history = {}
    for path in paths:
        with io.open(path, encoding='utf-8') as f:
            for line_no, line in enumerate(f, 1):
                if not line.strip():
                    continue
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                tc = row.get('tc') or row.get('id')
                if not tc:
                    continue
                tc = str(tc).strip()
                key = _ts_key(row.get('ts'))
                latest[tc] = (key, row)
                history.setdefault(tc, []).append((key, row))
    return latest, history


def _build_groups(latest, statuses):
    groups = {}
    for tc in sorted(latest):
        row = latest[tc][1] if isinstance(latest[tc], tuple) else latest[tc]
        st, retest = _status(row)
        if _is_pass(st) or retest:
            continue
        if statuses and st not in statuses:
            continue
        gk = _group_key(row)
        g = groups.setdefault(gk, {'key': gk, 'status': st, 'rows': []})
        g['rows'].append((tc, row))
    ordered = sorted(groups.values(), key=lambda g: (-len(g['rows']), g['status'], g['key']))
    for g in ordered:
        g['id'] = _group_id(g['key'])
    return ordered


def _common_condition(rows):
    vals = [str(r.get('unblock_condition') or '').strip() for _, r in rows]
    vals = [v for v in vals if v]
    if not vals:
        return '—'
    uniq = sorted(set(vals))
    if len(uniq) == 1:
        return uniq[0]
    return uniq[0] + ('（组内另有 %d 种表述）' % (len(uniq) - 1))


def _emit_group(g, as_json=False, first_override=''):
    batch = _can_batch(g['status'])
    first_tc, first_reason = _suggest_first(g['rows'], first_override)
    channel = _suggest_channel(g['rows'])
    if as_json:
        return {
            'id': g['id'],
            'status': g['status'],
            'key': g['key'],
            'count': len(g['rows']),
            'tcs': [tc for tc, _ in g['rows']],
            'unblock_condition': _common_condition(g['rows']),
            'batch_retest': batch,
            'suggest_reply': ('同组' + _RETEST_LETTER[g['status']]) if batch else '',
            'suggested_channel': channel,
            'suggested_first': first_tc,
            'suggested_first_reason': first_reason,
        }
    if batch:
        if len(g['rows']) == 1:
            tip = ('  建议：本组仅 1 条（首验即本条），按单条复核卡处理（回复对应字母拍板；'
                   '转补测按本条终态选项字母）')
        else:
            tip = ('  建议：首验条优先 %s（%s）；首条复测 PASS → 先只读探针确认现成样本，'
                   '对其余可行条逐条批量预复测（逐 TC 账本复测行＋证据；连续 2 条同因仍阻塞即止损），'
                   'PASS 自动销项、仍非 PASS 再呈报复核；或回复「同组%s」一次拍板整组 %d 条转补测'
                   % (first_tc, first_reason, _RETEST_LETTER[g['status']], len(g['rows'])))
    else:
        tip = '  提示：本组为 %s 待复核，不适用「首验通过→批量预复测」；按逐条复核或 §16.4 同因一次拍板处理' % g['status']
    lines = [
        '【同类组 %s】%s｜%s｜待复核 %d 条%s' % (g['id'], g['status'], g['key'], len(g['rows']),
                                             '' if batch else '（仅归类）'),
        '  共同解除/阻断：' + _common_condition(g['rows']),
        '  建议验证通道：%s（批量前先只读探针：查现成有效账单/月账/样本；无样本则停，不空跑）' % channel
        if batch else '  建议验证通道：—（不适用自动预复测）',
        '  建议首验条：%s（%s；可用 --first 覆盖）' % (first_tc, first_reason) if batch else '  建议首验条：—',
        '  成员：' + '｜'.join('%s %s' % (tc, _title(r)) for tc, r in g['rows']),
        tip,
    ]
    return '\n'.join(lines)


def _print_index(groups):
    def esc(v):
        return str(v).replace('|', '\\|').replace('\n', ' ')
    print('### 同类组索引表（自动生成·闭环§16.9）')
    print('| 组号 | 终态 | 待复核条数 | 共同阻断/解除条件 | 建议验证通道 | 建议首验条 | 批量预复测 |')
    print('| --- | --- | ---: | --- | --- | --- | --- |')
    for g in groups:
        batch = _can_batch(g['status'])
        first_tc, _ = _suggest_first(g['rows'])
        print('| %s | %s | %d | %s | %s | %s | %s |' % (
            esc(g['id']), esc(g['status']), len(g['rows']), esc(_common_condition(g['rows'])),
            esc(_suggest_channel(g['rows'])) if batch else '—',
            esc(first_tc) if batch else '—',
            ('适用（`同组%s`）' % _RETEST_LETTER[g['status']]) if batch else '不适用'))


def _print_tc(tc, latest, history, statuses, first_override=''):
    if tc not in latest:
        print('账本中找不到 %s' % tc)
        return 1
    cur_row = latest[tc][1] if isinstance(latest[tc], tuple) else latest[tc]
    cur_st, cur_retest = _status(cur_row)
    print('%s 最新状态：%s（%s）%s' % (
        tc, cur_st or '?', cur_row.get('ts', '?'), ' ' + _title(cur_row) if _title(cur_row) else ''))
    src = None
    if not (_is_pass(cur_st) or cur_retest) and (not statuses or cur_st in statuses):
        src = cur_row
    else:
        cands = [(k, r) for k, r in history.get(tc, [])
                 if not (_is_pass(_status(r)[0]) or _status(r)[1])]
        if cands:
            src = max(cands, key=lambda x: x[0])[1]
    if src is None:
        print('该条没有历史非 PASS 记录，无同类组可归')
        return 0
    src_st = _status(src)[0]
    gk = _group_key(src)
    print('原同类组：%s｜%s' % (_group_id(gk), gk))
    groups = _build_groups(latest, [src_st])
    hit = next((g for g in groups if g['key'] == gk), None)
    if not hit:
        print('该同类组当前已无待复核条（全部 PASS 或已不在待复核范围）')
        return 0
    peers = [(t, r) for t, r in hit['rows'] if t != tc]
    if _is_pass(cur_st) or cur_retest:
        print('该条已 PASS（复测）；原同类组剩余待复核 %d 条：' % len(peers))
    else:
        print('该条仍在同类组待复核中；同组另有 %d 条：' % len(peers))
    for t, r in peers:
        print('  - %s %s' % (t, _title(r)))
    if _can_batch(src_st):
        first_tc, first_reason = _suggest_first(hit['rows'], first_override)
        print('建议验证通道：%s；建议首验条：%s（%s）' % (_suggest_channel(hit['rows']), first_tc, first_reason))
        print('批量前先只读探针查现成样本；无样本不空跑。首条复测 PASS → 同组其余可行条逐条预复测'
              '（连续 2 条同因仍阻塞即止损）；或回复「同组%s」一次拍板整组转补测。'
              % _RETEST_LETTER[src_st])
    return 0


def main():
    ap = argparse.ArgumentParser(description='待复核非 PASS 同类组分组器（闭环标准 §16.9）')
    ap.add_argument('ledgers', nargs='+', help='账本 jsonl 文件（可多个，同 TC 以文件内最后一条为准）')
    ap.add_argument('--status', default='', help='只看指定终态（逗号分隔，如 BLOCKED,FAIL；默认全部非 PASS）')
    ap.add_argument('--tc', default='', help='查询某 TC 所属同类组及同组剩余待复核条')
    ap.add_argument('--first', default='', help='覆盖建议首验条（须属于对应组）')
    ap.add_argument('--index', action='store_true', help='输出可直接贴入报告的 Markdown 同类组索引表')
    ap.add_argument('--json', action='store_true', help='JSON 输出')
    args = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    statuses = [s.strip().upper() for s in args.status.split(',') if s.strip()]
    latest, history = _read_ledgers(args.ledgers)
    if args.tc:
        return _print_tc(args.tc.strip(), latest, history, statuses, args.first.strip())
    groups = _build_groups(latest, statuses)
    pending = sum(len(g['rows']) for g in groups)
    if args.index:
        _print_index(groups)
        return 0
    if args.json:
        print(json.dumps({'pending': pending, 'groups': [
            _emit_group(g, True, args.first.strip()) for g in groups]},
                         ensure_ascii=False, indent=2))
    else:
        print('待复核非 PASS 共 %d 条，按同类组拆分 %d 组：' % (pending, len(groups)))
        for g in groups:
            print(_emit_group(g, False, args.first.strip()))
        if groups:
            print('回执：可批量预复测的同类组可回复「同组B」/「同组A」（按终态对应转补测字母）一次拍板；'
                  '首验条复核复测通过后，先只读探针再对其余可行条批量预复测（§16.9）。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
