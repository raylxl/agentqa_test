# -*- coding: utf-8 -*-
"""gen_review_packets.py — 执行复核包生成器（usecase-execution-challenger 配套·通用版）
输入：账本jsonl（同TC取末次判定）+ 机器规格json + 证据件目录 + 用例册MD（#### TC- 块；竖排五行为规范形态、横排五列兼容——2026-12-07 起两种都认）
输出：按 --group 分路的复核包 jsonl（每行：tc/title/pre/step/exp/spec/verdict/摘要/备注/evid_exists）
用法：python gen_review_packets.py --ledger X.jsonl --specs X.json --evid DIR --md 册.md --out DIR [--group tab|prefix|flat]
"""
import sys, io, os, re, json, argparse, collections
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

ap = argparse.ArgumentParser()
ap.add_argument('--ledger', required=True)
ap.add_argument('--specs', default=None)
ap.add_argument('--evid', required=True)
ap.add_argument('--md', required=True)
ap.add_argument('--out', required=True)
ap.add_argument('--group', default='tab', choices=['tab', 'prefix', 'flat'])
ap.add_argument('--title-cut', type=int, default=1200, help='册原文每字段截断长度')
A = ap.parse_args()
os.makedirs(A.out, exist_ok=True)

# 1) 账本末次判定
final = {}
for line in io.open(A.ledger, encoding='utf-8'):
    if not line.strip(): continue
    try: d = json.loads(line)
    except Exception: continue
    if d.get('TC') or d.get('tc'):
        tc = d.get('TC') or d.get('tc')
        final[tc] = d

# 2) 规格
specs = {}
if A.specs and os.path.exists(A.specs):
    for s in json.load(io.open(A.specs, encoding='utf-8')):
        specs[s.get('tc') or s.get('TC')] = s

# 3) 册原文（#### TC- 块；竖排为规范形态，横排五列兼容）
FIVE = ('前置条件', '操作步骤', '预期结果', '判断依据', '测试方法')

def g(block, row):
    """取用例块里某字段原文。两种形态都认（《MD用例册格式与展示标准_v1》§六）：
    竖排（规范形态）=「| 字段名 | 内容 |」取字段行；横排（兼容）=五列表头之后的数据行按列取。
    2026-12-07 前只认竖排，喂横排册会把表头行文字当成字段读出来。"""
    lines = block.split('\n')
    for i, ln in enumerate(lines):
        cells = [c.strip() for c in ln.strip().strip('|').split('|')]
        if len(cells) == 5 and tuple(cells) == FIVE:      # 横排表头：其后第一条非分隔表格行是数据行
            for ln2 in lines[i + 1:]:
                if not ln2.strip().startswith('|'):
                    continue
                c2 = [c.strip() for c in ln2.strip().strip('|').split('|')]
                if c2 and all(re.fullmatch(r'-{3,}', c) for c in c2):
                    continue
                return c2[FIVE.index(row)] if len(c2) >= 5 else ''
            return ''
    for ln in lines:                                       # 竖排字段行：取右格原文（去掉行尾竖线；格内再有竖线原样保留）
        m = re.search(r'\|\s*' + row + r'\s*\|\s*(.*)$', ln)
        if not m:
            continue
        v = m.group(1).strip()
        return v[:-1].strip() if v.endswith('|') else v
    return ''
s = io.open(A.md, encoding='utf-8').read()
cases = {}
for m in re.finditer(r'####\s+(TC-[A-Za-z0-9\-_]+)[^\n]*\n(.*?)(?=\n####\s+TC-|\n###\s|\Z)', s, re.S):
    tc, body = m.group(1), m.group(2)
    if '~~' in m.group(0).split('\n')[0]:   # 失效标识条照收（复核失效合理性）
        pass
    cases[tc] = {'tc': tc,
                 'title': m.group(0).split('\n')[0][len(tc) + 5:].strip(' （(P012)）')[:80],
                 'pre': g(body, '前置条件')[:A.title_cut],
                 'step': g(body, '操作步骤')[:600],
                 'exp': g(body, '预期结果')[:600]}

# 4) 组包
def group_of(tc, spec):
    if A.group == 'tab' and spec and spec.get('tab'): return str(spec['tab'])
    if A.group == 'prefix': return tc.split('-')[1] if '-' in tc else 'misc'
    return 'all'

pkt = collections.defaultdict(list)
no_md, no_verdict = [], []
seen = set()
for tc, v in final.items():
    if tc in seen: continue
    seen.add(tc)
    spec = specs.get(tc, {})
    md = cases.get(tc)
    if not md:
        md = {'tc': tc, 'title': spec.get('title', ''), 'pre': '', 'step': '', 'exp': ''}
        no_md.append(tc)
    ep = os.path.join(A.evid, tc + '.json')
    pkt[group_of(tc, spec)].append({**md,
        'spec': {k: spec.get(k) for k in ('quotes', 'quote', 'pushes', 'push', 'expects', 'expect_costs', 'skip_reason', 'note', 'tab')},
        'verdict': v.get('判定', '(未落账)'), '摘要': str(v.get('实际摘要', ''))[:400],
        '备注': str(v.get('备注', ''))[:200], 'ts': v.get('ts', ''), 'evid_exists': os.path.exists(ep)})
stat = {}
for k, rows in sorted(pkt.items()):
    p = os.path.join(A.out, f'review_{k}.jsonl')
    with io.open(p, 'w', encoding='utf-8') as f:
        for r in rows: f.write(json.dumps(r, ensure_ascii=False) + '\n')
    stat[k] = dict(collections.Counter(r['verdict'] for r in rows))
print('复核包就绪:', json.dumps(stat, ensure_ascii=False))
if no_md: print('⚠册中未找到(仍入包,原文空):', no_md[:10], '...共', len(no_md)) if len(no_md) > 10 else print('⚠册中未找到:', no_md)
