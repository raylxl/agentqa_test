# -*- coding: utf-8 -*-
"""review_writeback_check.py — 复核结束回写闸门（2026-12-26 立）

依据：用户要求「每次复核结束要回写相关用例/执行证据/测试报告等文档，不要遗漏回写数据；
后续查进度不要再问复核过的结果是什么；复核后回写要有流程节点检查」。
正本＝《执行反馈闭环标准_v1》§16.10「复核结束回写闸门」。

用法：
  python -X utf8 review_writeback_check.py --ledger <账本1.jsonl> [--ledger <账本2.jsonl> ...] \
      --report <测试报告.md> [--failure-report <失败用例报告.md>] \
      [--writeback <writeback_pending.jsonl>] [--casebook <用例册正本.md>] \
      [--since YYYY-MM-DD] [--progress] [--json]

检查对象：测试报告附B 中已有有效拍板行（复核人＋日期＋结论）的全部 TC，逐条核对：
  ① 附A-1：行在、终态与账本一致、复核状态已同步（非待复核/退回补证对应）、复核记录=附B#<TC>；
  ② 账本：有复核结论记录（reviewStatus/reviewConclusion/reviewer/reviewDate 或 reviewNote
     或拍板后 rejudge/retest/defect-attribution 等落账行）；
  ③ 建缺陷：账本 defectId 与报告（附B/附A-1/失败卡）缺陷单号均已回填；
  ④ 改用例口径：writeback_pending 有 done 记录且无 pending 残留（可选 --casebook 验锚点）；
  ⑤ 退回补证/转补测/确认待复验：有后续账本行（无则黄=跨轮跟进，不阻断复核结题回写）；
  ⑥ 失败用例报告卡（FAIL/SUSPEND）/测试报告 A2 复核卡（其余）已追写「复核回写」标注，
     不得停留在建议/待复核态；
  ⑦ 回写台账 writeback_pending.jsonl 对已复核 TC 无 pending 残留（XMind/xlsx 挂起重出豁免）；
  ⑧ 已引用证据路径存在性（缺失=黄，提示核对）。

输出：
  --progress：打印全部非 PASS 的当前复核结果总表（已复核结论直接复用，禁止再问用户）；
  --json：结构化输出；退出码 0=闸门绿，1=存在红项（禁标已闭环/禁收尾），2=参数错误。
"""
import argparse
import datetime as _dt
import io
import json
import os
import re
import sys

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass


STATUS_ALIAS = {
    '通过': 'PASS', '失败': 'FAIL', '受阻': 'BLOCKED', '阻塞': 'BLOCKED',
    '挂起': 'SUSPEND', '待复验': 'SUSPEND', '观察': 'OBSERVE', '观察项': 'OBSERVE',
    '未执行': 'NOT_EXECUTED',
}
CONCLUSIONS = (
    '建缺陷', '改用例口径', '需求变更转答疑', '退回补证', '转补测',
    '确认待复验', '确认环境阻塞', '确认观察项', '不测风险接受',
)
FOLLOWUP_KINDS = (
    'rejudge', 'retest', 'defect-attribution', 'retest-review', 'retest-review-correction',
    'method-review-retraction', 'data-review-correction',
)
REVIEW_HINT_WORDS = ('用户', '复核', '拍板', '确认', '纠正')


def norm_status(raw):
    s = str(raw or '').strip()
    s = re.split(r'[（(]', s)[0].strip().upper()
    return STATUS_ALIAS.get(s, s)


def norm_tc(raw):
    s = str(raw or '').strip()
    m = re.search(r'(TC-[A-Za-z0-9]+-[0-9A-Za-z-]+)', s)
    return m.group(1) if m else s


def parse_ts(value):
    s = str(value or '').strip()
    if not s:
        return None
    try:
        return _dt.datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp()
    except Exception:
        m = re.match(r'^(\d{4}-\d{2}-\d{2})', s)
        if m:
            try:
                return _dt.datetime.strptime(m.group(1), '%Y-%m-%d').timestamp()
            except Exception:
                return None
    return None


def date_of(value):
    s = str(value or '')
    m = re.search(r'(\d{4}-\d{2}-\d{2})', s)
    return m.group(1) if m else ''


def read_ledger(paths):
    rows = []
    seq = 0
    for path in paths:
        if not os.path.exists(path):
            continue
        with io.open(path, encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except Exception:
                    try:
                        arr = json.loads(line)
                    except Exception:
                        continue
                    objs = arr if isinstance(arr, list) else [arr]
                else:
                    objs = [obj] if isinstance(obj, dict) else []
                for o in objs:
                    if not isinstance(o, dict):
                        continue
                    tc = norm_tc(o.get('tc') or o.get('id') or '')
                    if not re.match(r'^TC-[A-Za-z0-9]+-[0-9A-Za-z-]+$', tc):
                        continue
                    seq += 1
                    o = dict(o)
                    o['_tc'] = tc
                    o['_seq'] = seq
                    o['_ts'] = parse_ts(o.get('ts') or o.get('retestedAt') or o.get('revisedAt') or '')
                    rows.append(o)
    return rows


def latest_by_tc(rows):
    latest = {}
    for r in rows:
        tc = r['_tc']
        cur = latest.get(tc)
        key = (r['_ts'] if r['_ts'] is not None else -1, r['_seq'])
        if cur is None or key >= cur[0]:
            latest[tc] = (key, r)
    return {tc: v[1] for tc, v in latest.items()}


def rows_by_tc(rows):
    out = {}
    for r in rows:
        out.setdefault(r['_tc'], []).append(r)
    for v in out.values():
        v.sort(key=lambda r: (r['_ts'] if r['_ts'] is not None else -1, r['_seq']))
    return out


def appendix(md, letter):
    m = re.search(r'(?ms)^##\s*附' + re.escape(letter) + r'[^\n]*\n(.*?)(?=^##\s|\Z)', md)
    return m.group(1) if m else ''


def parse_a1(md):
    rows = {}
    header = None
    m = re.search(r'(?ms)^###\s*附A-1[^\n]*\n(.*?)(?=^###\s|^##\s|\Z)', md)
    if not m:
        return rows, header
    for line in m.group(1).splitlines():
        if not line.strip().startswith('|'):
            continue
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        norm = [c.replace(' ', '') for c in cells]
        if 'TC编号' in norm:
            header = norm
            continue
        if len(cells) < 10:
            continue
        if re.match(r'^TC-[A-Za-z0-9]+-[0-9A-Za-z-]+$', cells[1]):
            rows[cells[1]] = cells
    return rows, header


REVIEW_RE = re.compile(
    r'复核人\s*[：:]\s*([^|｜\n]+?)\s*[｜|]\s*日期\s*[：:]\s*(\d{4}-\d{2}-\d{2})\s*[｜|]\s*结论\s*[：:]\s*([^\s|｜；;，,。（(]+)'
)


def parse_b(md):
    sec = appendix(md, 'B')
    reviews = {}
    for line in sec.splitlines():
        if not line.strip().startswith('|'):
            continue
        m = REVIEW_RE.search(line)
        tc = norm_tc(line)
        if not m or not tc:
            continue
        c = m.group(3).strip()
        if c not in CONCLUSIONS:
            continue
        reviews[tc] = {
            'reviewer': m.group(1).strip(),
            'date': m.group(2).strip(),
            'conclusion': c,
            'line': line,
        }
    return reviews


def find_card(md, tc, heading_hint=None):
    """取 tc 对应卡片小节；heading_hint 用于 A2-复核卡#<TC> 形态。"""
    pats = []
    if heading_hint:
        pats.append(r'(?m)^#{2,6}\s*[^\n]*' + re.escape(heading_hint) + r'[^\n]*$')
    pats.append(r'(?m)^#{2,6}\s*[^\n]*' + re.escape(tc) + r'(?![A-Za-z0-9_-])[^\n]*$')
    for pat in pats:
        m = re.search(pat, md)
        if not m:
            continue
        start = m.start()
        lvl = len(m.group(0)) - len(m.group(0).lstrip('#'))
        nxt = re.search(r'(?m)^#{1,' + str(lvl) + r'}\s', md[m.end():])
        end = m.end() + nxt.start() if nxt else len(md)
        return md[start:end]
    return ''


def has_card_annotation(section, conclusion, tc):
    """卡片须有完整「复核回写」固定行（防只写标记/只留建议结论冒充已回写）。"""
    if not section:
        return False
    for m in re.finditer(r'复核回写\s*[：:]\s*([^\n|]+)', section):
        line = m.group(0)
        if not re.match(r'复核回写\s*[：:]\s*(已拍板|退回补证|已闭环)\s*([｜|]|$)', line):
            continue
        if not re.search(r'结论\s*[：:]\s*' + re.escape(conclusion), line):
            continue
        if not re.search(r'复核人\s*[：:]\s*[^｜|\s]+', line):
            continue
        if not re.search(r'日期\s*[：:]\s*\d{4}-\d{2}-\d{2}', line):
            continue
        if not tc_in_text(line, '附B#' + tc):
            continue
        if not re.search(r'后续\s*[：:]\s*[^｜|\s]+', line):
            continue
        dm = re.search(r'缺陷单号\s*[：:]\s*([^｜|]+)', line)
        if not dm:
            continue
        if conclusion == '建缺陷' and not re.search(r'ISS\d+', dm.group(1)):
            continue
        return True
    return False


def load_writeback(paths):
    out = []
    for p in paths:
        if not p or not os.path.exists(p):
            continue
        with io.open(p, encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    o = json.loads(line)
                except Exception:
                    continue
                if isinstance(o, dict):
                    o['_path'] = p
                    out.append(o)
    return out


def discover_writeback(paths):
    found = []
    for p in paths:
        d = os.path.dirname(os.path.abspath(p))
        for _ in range(5):
            cand = os.path.join(d, 'writeback_pending.jsonl')
            if os.path.exists(cand) and cand not in found:
                found.append(cand)
                break
            nd = os.path.dirname(d)
            if nd == d:
                break
            d = nd
    return found


def tc_in_text(text, tc):
    return bool(re.search(r'(?<![A-Za-z0-9_-])' + re.escape(tc) + r'(?![A-Za-z0-9_-])', str(text or '')))


def ledger_review_record(rows, conclusion, review_date):
    for r in rows:
        rs = str(r.get('reviewStatus') or '').strip()
        rc = str(r.get('reviewConclusion') or '').strip()
        if rc == conclusion:
            return r, 'reviewConclusion'
        if rs and rs not in ('待复核',):
            return r, 'reviewStatus'
        if r.get('reviewer') and r.get('reviewDate'):
            return r, 'reviewer+reviewDate'
        note = ' '.join(str(r.get(k) or '') for k in ('reviewNote', 'basis', 'detail', 'note'))
        if r.get('reviewNote') and any(w in note for w in REVIEW_HINT_WORDS):
            return r, 'reviewNote'
        kind = str(r.get('kind') or '')
        if kind in FOLLOWUP_KINDS or kind.startswith('retest') or kind.startswith('rejudge'):
            d = date_of(r.get('ts') or r.get('retestedAt') or r.get('revisedAt') or r.get('reviewedAt') or '')
            if not review_date or not d or d >= review_date:
                return r, f'row:{kind}'
    return None, ''


def gen_casebook_index(path):
    if not path or not os.path.exists(path):
        return {}
    segs = {}
    cur = None
    pat = re.compile(r'^####\s+(?:~~)?(TC-[A-Za-z0-9]+-[0-9A-Za-z-]+)')
    with io.open(path, encoding='utf-8') as f:
        for line in f:
            s = line.rstrip('\n')
            m = pat.match(s)
            if m:
                cur = m.group(1)
                segs[cur] = [s]
            elif cur is not None:
                if s.startswith('#### ') or s.startswith('## '):
                    cur = None
                else:
                    segs[cur].append(s)
    return {k: '\n'.join(v) for k, v in segs.items()}


def add_issue(bucket, tc, msg):
    bucket.append({'tc': tc, 'msg': msg})


def main(argv=None):
    ap = argparse.ArgumentParser(description='复核结束回写闸门（闭环§16.10）')
    ap.add_argument('--ledger', action='append', required=True, help='执行账本 jsonl，可多次给')
    ap.add_argument('--report', required=True, help='测试报告 md')
    ap.add_argument('--failure-report', default='', help='失败用例报告 md（缺省自动由报告名派生）')
    ap.add_argument('--writeback', action='append', default=[], help='writeback_pending.jsonl（缺省自动上溯查找）')
    ap.add_argument('--casebook', default='', help='用例册正本 md（可选，改用例口径锚点校验）')
    ap.add_argument('--since', default='', help='只强制检查复核日期 >= YYYY-MM-DD 的条目（历史豁免）')
    ap.add_argument('--progress', action='store_true', help='打印全部非 PASS 当前复核结果总表')
    ap.add_argument('--json', action='store_true', help='JSON 输出')
    args = ap.parse_args(argv)

    for p in [args.report] + args.ledger:
        if not os.path.exists(p):
            print(f'参数错误：文件不存在：{p}', file=sys.stderr)
            return 2
    with io.open(args.report, encoding='utf-8') as f:
        md = f.read()

    rows = read_ledger(args.ledger)
    if not rows:
        print('参数错误：账本未解析出任何 TC 行', file=sys.stderr)
        return 2
    latest = latest_by_tc(rows)
    by_tc = rows_by_tc(rows)

    a1_rows, a1_header = parse_a1(md)
    b_reviews = parse_b(md)
    nonpass = {tc: r for tc, r in latest.items() if norm_status(r.get('status') or r.get('verdict')) != 'PASS'}

    fr_path = args.failure_report
    if not fr_path:
        cand = args.report.replace('_测试报告_', '_失败用例报告_')
        if cand != args.report and os.path.exists(cand):
            fr_path = cand
    fr_md = ''
    if fr_path and os.path.exists(fr_path):
        with io.open(fr_path, encoding='utf-8') as f:
            fr_md = f.read()

    wb_paths = args.writeback or discover_writeback(args.ledger + [args.report])
    wb_rows = load_writeback(wb_paths)
    casebook = gen_casebook_index(args.casebook) if args.casebook else {}

    reds, yellows, greens = [], [], []
    per_tc = []
    checked = 0
    skipped_hist = 0

    # 反向核对：账本已记复核结论但附B无拍板行＝复核结果未回写报告
    for tc in sorted(latest):
        if tc in b_reviews:
            continue
        r = latest[tc]
        rc = str(r.get('reviewConclusion') or '').strip()
        rs = str(r.get('reviewStatus') or '').strip()
        if rc in CONCLUSIONS or rs in ('已拍板', '退回补证', '已闭环'):
            add_issue(reds, tc, '账本已记复核结论但测试报告附B缺拍板行（复核结果未回写报告）')
            per_tc.append({
                'tc': tc, 'status': norm_status(r.get('status') or r.get('verdict')),
                'conclusion': rc or rs, 'reviewer': str(r.get('reviewer') or ''),
                'date': date_of(r.get('reviewDate') or r.get('ts') or ''),
                'result': 'RED', 'reds': ['账本已记复核结论但测试报告附B缺拍板行'],
                'yellows': [], 'notes': [],
            })

    for tc in sorted(b_reviews):
        b = b_reviews[tc]
        conclusion = b['conclusion']
        review_date = b['date']
        row_issues_red = []
        row_issues_yellow = []
        row_notes_green = []
        if args.since and review_date < args.since:
            skipped_hist += 1
            per_tc.append({
                'tc': tc, 'status': norm_status((latest.get(tc) or {}).get('status')),
                'conclusion': conclusion, 'reviewer': b['reviewer'], 'date': review_date,
                'result': 'SKIP_HISTORY', 'notes': [],
            })
            continue
        checked += 1
        st = norm_status((latest.get(tc) or {}).get('status') or (latest.get(tc) or {}).get('verdict'))
        lc = a1_rows.get(tc)

        # ① 附A-1 同步
        if lc is None:
            add_issue(row_issues_red, tc, f'附A-1 缺行（{tc} 终态 {st or "?"}）')
        else:
            lst = lc[5].strip()
            lrec = lc[8].strip()
            if lc[4].strip().upper() != st:
                add_issue(row_issues_red, tc, f'附A-1 终态写 {lc[4].strip()!r} 与账本 {st} 不符')
            if lst == '待复核':
                add_issue(row_issues_red, tc, '附A-1 复核状态仍=待复核（拍板后未同步）')
            elif conclusion == '退回补证' and lst != '退回补证':
                add_issue(row_issues_red, tc, f'附A-1 复核状态应为退回补证，实为 {lst!r}')
            elif conclusion != '退回补证' and lst not in ('已拍板', '已闭环'):
                add_issue(row_issues_red, tc, f'附A-1 复核状态非法/未同步：{lst!r}（结论={conclusion}）')
            if not tc_in_text(lrec, '附B#' + tc):
                add_issue(row_issues_red, tc, f'附A-1 复核记录须写 附B#{tc}，实为 {lrec!r}')
            else:
                row_notes_green.append('附A-1✓')

        # ② 账本复核记录
        lrows = by_tc.get(tc, [])
        rec_row, rec_by = ledger_review_record(lrows, conclusion, review_date)
        if rec_row is None:
            add_issue(row_issues_red, tc, '账本未见复核结论回写（reviewStatus/reviewConclusion/reviewer/reviewDate/reviewNote 或拍板后改判/复测行）')
        else:
            row_notes_green.append(f'账本复核✓({rec_by})')

        # ③ 建缺陷：单号双落（账本+报告）
        if conclusion == '建缺陷':
            led_ids = set()
            for r in lrows:
                for k in ('defectId', 'defect_code', 'defectCode'):
                    v = r.get(k)
                    if v:
                        led_ids.update(re.findall(r'ISS\d+', str(v)))
                for k in ('defectIds',):
                    v = r.get(k)
                    if isinstance(v, list):
                        for x in v:
                            led_ids.update(re.findall(r'ISS\d+', str(x)))
                    elif v:
                        led_ids.update(re.findall(r'ISS\d+', str(v)))
                if r.get('kind') == 'defect-attribution':
                    led_ids.update(re.findall(r'ISS\d+', str(r.get('reviewNote') or '') + ' ' + str(r.get('detail') or '')))
            doc_text = b['line'] + ' ' + (' '.join(lc) if lc else '')
            card = find_card(fr_md, tc) if fr_md else ''
            doc_text += ' ' + card
            doc_ids = set(re.findall(r'ISS\d+', doc_text))
            if not led_ids:
                add_issue(row_issues_red, tc, '建缺陷：账本未回填缺陷单号（defectId/defectIds）')
            if not doc_ids:
                add_issue(row_issues_red, tc, '建缺陷：报告附B/附A-1/失败卡未回填缺陷单号（ISS…）')
            if led_ids and doc_ids:
                row_notes_green.append('缺陷单号✓')

        # ④ 改用例口径：回写台账 done 且无 pending
        if conclusion == '改用例口径':
            related = [w for w in wb_rows if tc_in_text(w.get('tc', ''), tc)]
            pend = [w for w in related if w.get('status') == 'pending']
            done = [w for w in related if w.get('status') == 'done']
            bad_pend = []
            for w in pend:
                fld = str(w.get('field') or '')
                if 'xmind' in fld.lower() or 'xlsx' in fld.lower():
                    add_issue(row_issues_yellow, tc, f'改用例口径：XMind/xlsx 挂起重出 pending（{fld}）')
                else:
                    bad_pend.append(w)
            if bad_pend:
                add_issue(row_issues_red, tc, f'改用例口径：回写台账仍有 pending {len(bad_pend)} 条')
            if not done:
                add_issue(row_issues_red, tc, '改用例口径：回写台账无 done 记录（拍板回写义务须登记并过 writeback_check）')
            else:
                if args.casebook:
                    seg = casebook.get(tc, '')
                    for w in done:
                        new_val = str(w.get('new') or '')
                        if new_val and seg and new_val not in seg:
                            add_issue(row_issues_red, tc, f'改用例口径：done 锚点 {new_val!r} 在用例册该 TC 段落实文未命中')
                else:
                    add_issue(row_issues_yellow, tc, '改用例口径：未提供 --casebook，done 锚点未 grep 正本（建议补跑）')
                row_notes_green.append('回写台账done✓')

        # ⑤ 后续动作落账（交叉轮跟进：黄）
        if conclusion in ('退回补证', '转补测', '确认待复验'):
            later = []
            for r in lrows:
                d = date_of(r.get('ts') or r.get('retestedAt') or r.get('revisedAt') or r.get('reviewedAt') or '')
                kind = str(r.get('kind') or '')
                ev = str(r.get('evidence') or '')
                if d and review_date and d >= review_date and (
                    kind.startswith('retest') or kind.startswith('rejudge') or kind == 'defect-attribution' or ev or r.get('revisedStatus')
                ):
                    later.append(r)
            if not later:
                add_issue(row_issues_yellow, tc, f'结论「{conclusion}」后尚未见补证/复测账本行（跨轮跟进，待落账）')
            else:
                row_notes_green.append('后续落账✓')

        # ⑥ 报告卡片复核回写标注
        if st in ('FAIL', 'SUSPEND'):
            if not fr_md:
                add_issue(row_issues_red, tc, '缺失败用例报告，无法核对失败卡复核回写标注')
            else:
                card = find_card(fr_md, tc)
                if not card:
                    add_issue(row_issues_red, tc, '失败用例报告缺该 TC 卡片')
                elif not has_card_annotation(card, conclusion, tc):
                    add_issue(row_issues_red, tc, f'失败卡未回写复核结论（仅建议/待复核态；须追写「复核回写：…结论：{conclusion}…附B#{tc}」）')
                else:
                    row_notes_green.append('失败卡复核✓')
                    if conclusion == '建缺陷' and not re.search(r'ISS\d+', card):
                        add_issue(row_issues_red, tc, '失败卡缺缺陷单号（ISS…）')
        else:
            card = find_card(md, tc, heading_hint='A2-复核卡#' + tc)
            if not card:
                add_issue(row_issues_red, tc, '测试报告缺 A2-复核卡#<TC> 小节')
            elif not has_card_annotation(card, conclusion, tc):
                if re.search(r'复核状态\s*[：:|｜]\s*待复核', card):
                    add_issue(row_issues_red, tc, 'A2-复核卡仍写复核状态=待复核（拍板后未同步）')
                else:
                    add_issue(row_issues_red, tc, f'A2-复核卡未回写复核结论（须追写「复核回写：…结论：{conclusion}…附B#{tc}」）')
            else:
                row_notes_green.append('A2复核卡✓')

        # ⑦ writeback_pending 对已复核 TC 的 pending 残留（通用）
        if conclusion != '改用例口径':
            for w in wb_rows:
                if w.get('status') != 'pending' or not tc_in_text(w.get('tc', ''), tc):
                    continue
                fld = str(w.get('field') or '')
                if 'xmind' in fld.lower() or 'xlsx' in fld.lower():
                    add_issue(row_issues_yellow, tc, f'XMind/xlsx 挂起重出 pending（{fld}）')
                else:
                    add_issue(row_issues_red, tc, f'回写台账 pending 残留：{fld} → {w.get("new")}')

        # ⑧ 证据路径存在性（引用即核对，缺=黄）
        for r in lrows:
            d = date_of(r.get('ts') or r.get('retestedAt') or r.get('revisedAt') or '')
            if review_date and d and d < review_date:
                continue
            ev = str(r.get('evidence') or '').strip()
            if ev and (':/' in ev or ev.startswith('/')):
                if not os.path.exists(ev):
                    add_issue(row_issues_yellow, tc, f'证据路径不存在：{ev}')

        for x in row_issues_red:
            reds.append(x)
        for x in row_issues_yellow:
            yellows.append(x)
        for x in row_notes_green:
            greens.append({'tc': tc, 'msg': x})
        per_tc.append({
            'tc': tc, 'status': st, 'conclusion': conclusion,
            'reviewer': b['reviewer'], 'date': review_date,
            'result': 'RED' if row_issues_red else ('YELLOW' if row_issues_yellow else 'GREEN'),
            'reds': [x['msg'] for x in row_issues_red],
            'yellows': [x['msg'] for x in row_issues_yellow],
            'notes': row_notes_green,
        })

    # 进度表：全部非 PASS（复核状态/结论从附B读，未复核=待复核）
    progress_rows = []
    for tc, r in sorted(nonpass.items(), key=lambda kv: (kv[1].get('_seq', 0), kv[0])):
        st = norm_status(r.get('status') or r.get('verdict'))
        b = b_reviews.get(tc)
        lc = a1_rows.get(tc)
        a1_status = lc[5].strip() if lc else ''
        defect_src = ' '.join(lc) if lc else ''
        if b:
            defect_src += ' ' + b['line']
        if b and a1_status in ('已拍板', '退回补证', '已闭环'):
            review_status = a1_status
        elif b:
            review_status = '退回补证' if b['conclusion'] == '退回补证' else '已拍板'
        else:
            review_status = a1_status or '待复核'
        progress_rows.append({
            'tc': tc, 'status': st,
            'review_status': review_status,
            'conclusion': b['conclusion'] if b else '',
            'reviewer': b['reviewer'] if b else '',
            'date': b['date'] if b else '',
            'defect': ', '.join(sorted(set(re.findall(r'ISS\d+', defect_src)))) if defect_src.strip() else '',
            'evidence': str(r.get('evidence') or ''),
        })

    result = {
        'checked': checked, 'skipped_history': skipped_hist,
        'nonpass_total': len(nonpass), 'reviewed_in_report': len(b_reviews),
        'pending_review': max(0, len(nonpass) - len([tc for tc in b_reviews if tc in nonpass])),
        'red_count': len(reds), 'yellow_count': len(yellows),
        'reds': reds, 'yellows': yellows, 'per_tc': per_tc, 'progress': progress_rows,
    }

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 1 if reds else 0

    print('=== review_writeback_check 复核结束回写闸门（闭环§16.10）===')
    print(f'数据源：账本 {len(args.ledger)} 个（{len(latest)} 条 TC；非 PASS {len(nonpass)} 条）｜报告已拍板 {len(b_reviews)} 条｜待复核 {result["pending_review"]} 条')
    if args.casebook:
        print(f'用例册锚点：{args.casebook}')
    if fr_md:
        print(f'失败用例报告：{os.path.basename(fr_path)}')
    if wb_paths:
        print(f'回写台账：{", ".join(wb_paths)}')
    if skipped_hist:
        print(f'历史豁免跳过（--since {args.since}）：{skipped_hist} 条')
    if checked == 0:
        print('✓ 报告附B无有效拍板行——无需执行复核后回写检查（未拍板项保持附A-1 待复核）')
        if result['pending_review']:
            print(f'  ⚠ 尚有 {result["pending_review"]} 条非 PASS 待复核（附A-1 状态=待复核）')
    for x in per_tc:
        mark = {'GREEN': '✓', 'YELLOW': '⚠', 'RED': '✗', 'SKIP_HISTORY': '↷'}[x['result']]
        if x['result'] == 'SKIP_HISTORY':
            print(f' {mark} {x["tc"]}（{x["status"]}）结论={x["conclusion"]} → 历史豁免')
            continue
        print(f' {mark} {x["tc"]}（{x["status"]}）结论={x["conclusion"]}｜复核人/日期={x["reviewer"]}/{x["date"]}｜' + ' '.join(x['notes']))
        for msg in x['reds']:
            print(f'     ✗ {msg}')
        for msg in x['yellows']:
            print(f'     ⚠ {msg}')
    if checked and not reds:
        print(f' ✓ 已复核 {checked} 条回写全链核对通过（附A-1/附B/账本/卡片/缺陷单号/回写台账）')
    if yellows:
        print(f' ⚠ 黄项 {len(yellows)} 条（跨轮跟进/证据核对，不阻断本轮复核结题，须后续销项）')
    if reds:
        print(f' ✗ 红项 {len(reds)} 条——复核结束回写不完整，禁标「已闭环」/禁收尾（§16.10）')

    if args.progress:
        print('\n=== 全部非 PASS 复核结果总表（查进度直接读此表，禁再问用户已复核结果）===')
        print('| TC | 终态 | 复核状态 | 复核结论 | 复核人 | 日期 | 缺陷单号 |')
        print('| --- | --- | --- | --- | --- | --- | --- |')
        for p in progress_rows:
            print(f'| {p["tc"]} | {p["status"]} | {p["review_status"]} | {p["conclusion"] or "—"} | {p["reviewer"] or "—"} | {p["date"] or "—"} | {p["defect"] or "—"} |')
        print(f'合计：非 PASS {len(progress_rows)} 条＝已拍板 {sum(1 for p in progress_rows if p["conclusion"])} 条／待复核 {sum(1 for p in progress_rows if not p["conclusion"])} 条')

    return 1 if reds else 0


if __name__ == '__main__':
    sys.exit(main())
