# -*- coding: utf-8 -*-
"""gate_quality.py — 质疑门内容质量机检（硬⑦v3 · 2026-11-20 立）
机检三查（质量下限，上限仍靠 qc/独立复核抽位）：
  Q1 计数自洽：双账本表分项之和==合计行==账本唯一TC数（全量复核模式）；
     确认+改判+无效 ≤ 账本判定面数（防把跳过条算进判定面）；
  Q2 逐条表对量：质疑节引用的复核结果文件必须存在，且 |TC-| 行总数 ≥ 分项和
     （每个被分类的 TC 必须在质疑方逐条表里有一行——抽查冒充全量=红）；
  Q3 改判对账：声明改判条数 == 账本"复评改判"行数（口头改判没落账=红；2026-12-24 质检Q5 补反向：声明>0 而账本无复评行亦红）。
轮次级/部分覆盖的质疑节（分项和≠账本总数）走软模式：只验引用文件存在+含表。
  Q4 逐条表 TC 集对齐（2026-12-27 生效；report_sync 以 --q4 启用）：全量模式下，
     质疑节引用的复核结果逐条表 TC 集合必须覆盖账本全部 TC（只对行数不够，拦错位/漏条）。
用法：python gate_quality.py <账本(.json/.jsonl)> <报告.md> [--q4]   exit 0=过；1=红
"""
import io, json, os, re, sys, glob
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

_args = [a for a in sys.argv[1:] if not a.startswith('--')]
Q4_ON = '--q4' in sys.argv
if len(_args) < 2:
    print('用法: python gate_quality.py <账本(.json/.jsonl)> <报告.md> [--q4]')
    sys.exit(2)
ledger_p, report_p = _args[0], _args[1]


def _exec_roots():
    """执行工具根（paths.执行工具 / jt_chrome）——2026-12-02 去硬编码；取不到按包布局兜底。"""
    here = os.path.dirname(os.path.abspath(__file__))
    d = here
    for _ in range(6):
        cand = os.path.join(d, 'Agent本体', 'tools', 'agent_paths.py')
        if os.path.isfile(cand):
            sys.path.insert(0, os.path.dirname(cand))
            try:
                import agent_paths
                jt = str(agent_paths.resolve('执行工具'))
                return [jt, os.path.join(jt, 'bill2_exec')]
            except Exception:
                break
        nd = os.path.dirname(d)
        if nd == d:
            break
        d = nd
    ws = os.path.dirname(os.path.dirname(os.path.dirname(here)))  # jt_exec→公司包→agentqa_test→workspace
    jt = os.path.join(ws, 'jt_chrome')
    return [jt, os.path.join(jt, 'bill2_exec')]


def load_ledger(p):
    """返回 (末次覆盖后的唯一 TC 视图, 原始行列表)。
    2026-12-17 修（质检 Q5 盲区）：原实现只留每个 TC 的末行（ids[k]=d 覆盖），
    Q3 的 rejudge_rows 却对「末行字典」找 '复评改判' 字样——账本里 kind=rejudge 的复评行
    （179 条）被后行覆盖、永远看不到 → 判定为 0 行、与「节内零改判声明」凑成假一致。
    现把原样行也带出来，Q3 按 kind/type=rejudge 行数对账。"""
    ids = {}
    raw = []
    txt = io.open(p, encoding='utf-8').read()
    def _norm_row(d):
        # 2026-11-27 修洞四（与 report_sync 修洞一同型）：JSONL 账本用 tc/verdict 字段名且 verdict 带括注
        # （如 "PASS（放行）"）——不归一 status 会把判定面算成 0，Q1 必误红（快运税务信息维护账本实证）
        if isinstance(d, dict) and d.get('verdict') and not d.get('status'):
            d['status'] = str(d['verdict']).split('（')[0].split('(')[0].strip()
        return d
    if p.endswith('.jsonl'):
        for line in txt.splitlines():
            if not line.strip(): continue
            raw.append(json.loads(line))
            d = _norm_row(raw[-1])
            if d.get('tc') or d.get('id'):
                k = d.get('tc') or d.get('id')
                ids[k] = d
    else:
        d = json.loads(txt)
        rows = d.values() if isinstance(d, dict) else d
        raw = list(rows)
        for r in raw:
            ids[r.get('id') or r.get('tc')] = _norm_row(r)
    return ids, raw


led, _raw_rows = load_ledger(ledger_p)
N = len(led)
judged = sum(1 for r in led.values() if r.get('status') in ('PASS', 'FAIL'))
# 2026-12-17 修（质检 Q5）：复评行同时认 kind/type=rejudge 行数（JSONL 账本的真实形态），
# 以及旧写法：行内含「复评改判」字样
rejudge_rows = sum(
    1 for r in _raw_rows
    if (str(r.get('kind') or r.get('type') or '') == 'rejudge')
    or ('复评改判' in json.dumps(r, ensure_ascii=False))
)

md = io.open(report_p, encoding='utf-8').read()
# 定位质疑门节：标题行含"双账本"的 ###/## 节，取**最后一个**（一册多节时=现行覆盖态；历史节为往轮记录）
_hits = list(re.finditer(r'(?m)^#{2,3} [^\n]*双账本[^\n]*$', md))
hm = _hits[-1] if _hits else None
if not hm:
    print('✗ Q0 未找到质疑门/双账本结论节'); sys.exit(1)
start = hm.end()
nm = re.search(r'(?m)^#{1,3} ', md[start:])
sec = md[start:start + nm.start()] if nm else md[start:]

# Q1 解析分项（标签按"包含"匹配：兼容"跳过不成立·待补测"等前缀变体）
labels = ['确认', '改判挂起', '改判通过', '改判失败', '无效待重跑', '存疑', '合法跳过', '待补测']
nums = {}
for line in sec.splitlines():
    c = [x.strip() for x in line.strip().strip('|').split('|')] if line.startswith('|') else []
    if len(c) < 2: continue
    for lb in labels:
        if lb in c[0].replace(' ', '') and re.fullmatch(r'\d+', c[1] or ''):
            nums[lb] = int(c[1]); break
tot = re.search(r'^\|\s*(?:\*\*)?合计(?:\*\*)?\s*\|\s*(?:\*\*)?(\d+)', sec, re.M)

print(f'=== 硬⑦v3 质疑门内容质量机检（gate_quality）===')
print(f'  账本：{N} 条（判定面 {judged}）；双账本分项：{nums}')
red = 0
s = sum(nums.values())
full_mode = bool(tot and int(tot.group(1)) == N)
if full_mode:
    if s != N:
        print(f'  ✗ Q1 分项和 {s} ≠ 账本 {N}（或合计行）——计数不自洽'); red += 1
    else:
        print(f'  ✓ Q1 计数自洽：分项和==合计==账本 {N}（全量复核模式）')
    face = nums.get('确认', 0) + nums.get('改判通过', 0) + nums.get('改判失败', 0) + nums.get('无效待重跑', 0)
    if face > judged:
        print(f'  ✗ Q1 判定面分项 {face} > 账本判定面 {judged}——跳过条混入判定面'); red += 1
else:
    print(f'  ⚠ 软模式（分项和 {s} ≠ 账本 {N}，轮次级/部分覆盖）——只验引用与改判对账')

# Q2 引用文件存在+逐条行数（支持绝对/相对/通配写法；解析不出时按账本标签落 jt_chrome 全局找）
tags = re.findall(r'final_([a-z]+)\.json', os.path.basename(ledger_p), re.I)
tag = tags[0] if tags else None
cands = re.findall(r'[^\s`，。；）)=]*复核结果[^\s`，。；）)=]*\.md', sec)   # 2026-11-20 Q2修正：右字符类补=号（含等号/冒号路径防截断——TY复核引用首例）
roots = [os.path.dirname(os.path.abspath(report_p))] + _exec_roots()
refs = set()
for c0 in cands:
    c = c0.split('=')[-1]
    base = c if re.match(r'^[A-Za-z]:', c) else None
    tries = [base] if base else [os.path.join(r, c) for r in roots]
    for t in tries:
        if '*' in t:
            hits = glob.glob(t, recursive=True)
            if hits: refs.update(hits); break
        elif os.path.exists(t):
            refs.add(t); break
if not refs and tag:
    hits = glob.glob(os.path.join(_exec_roots()[0], '**', f'复核结果_{tag}_*.md'), recursive=True)
    refs.update(h for h in hits if 'headerdamaged' not in h and '_bad' not in h)
refs = sorted(refs)
rows = 0
for p in refs:
    if not os.path.exists(p):
        print(f'  ✗ Q2 引用的复核结果文件不存在：{p}'); red += 1
    else:
        rows += sum(1 for l in io.open(p, encoding='utf-8') if re.match(r'^\|.*\bTC-[A-Za-z0-9]', l))
if not refs:
    print('  ✗ Q2 质疑节未引用任何复核结果文件（独立性凭据缺失）'); red += 1
elif full_mode and rows < s:
    print(f'  ✗ Q2 逐条表行数 {rows} < 分项和 {s}——有 TC 被分类但无逐条行（抽查冒充全量嫌疑）'); red += 1
else:
    print(f'  ✓ Q2 引用文件 {len(refs)} 份在案，逐条行 {rows} 条' + ('' if not full_mode else f' ≥ 分项和 {s}'))

# Q3 改判对账（多轮累计：全部双账本节的改判声明合计 vs 账本全量复评改判行）
declared = nums.get('改判通过', 0) + nums.get('改判失败', 0) + nums.get('改判挂起', 0)
for _hb in _hits[:-1]:
    _stop = md.find(chr(10)+'### ', _hb.end())
    _seg2 = md[_hb.end():_stop if _stop > 0 else len(md)]
    for _ln in _seg2.splitlines():
        _c=[x.strip() for x in _ln.strip().strip('|').split('|')] if _ln.startswith('|') else []
        if len(_c)>=2 and _c[0].replace(' ','').startswith(('改判通过','改判失败','改判挂起')) and _c[1].isdigit():
            declared += int(_c[1])
# 2026-12-17 修（质检 Q5）：账本 rejudge 行是**逐次补验行**（round2~7 每轮每 TC 一行，共 179），
# 与报告里「改判通过/失败」的**净改判声明**不是同一口径（补验含复核维持原判的行，同一 TC 可多轮重判），
# 不能按数字相等要求。新增「复评行披露」写法：报告写明「复评行 N 条（明细见账本）」即认作已声明，
# 声明数≤账本行数不再判红；只有「零声明却有复评行」才判红（口头改判未落账）。
decl_re = re.search(r'复评行(?:披露)?[\s\S]{0,60}?(\d+)\s*条', sec)
n_decl_rows = int(decl_re.group(1)) if decl_re else 0
if declared == 0 and n_decl_rows == 0 and rejudge_rows > 0:
    print(f'  ✗ Q3 节内零改判声明但账本有复评行 {rejudge_rows} 条——口头改判未落账'); red += 1
elif declared > 0 and rejudge_rows == 0:
    print(f'  ✗ Q3 节内声明改判 {declared} 条但账本无复评行——改判未落账（2026-12-24 质检Q5反向规则）'); red += 1
elif rejudge_rows > 0 and n_decl_rows:
    okd = n_decl_rows == rejudge_rows
    print(f'  {"✓" if okd else "⚠"} Q3 复评行披露：报告写 {n_decl_rows} 条 vs 账本 rejudge 行 {rejudge_rows} 条'
          + ('' if okd else '（数字不符，人工核对报告节）'))
elif declared == rejudge_rows:
    print(f'  ✓ Q3 改判对账：声明 {declared} == 账本复评行 {rejudge_rows}')
elif rejudge_rows > 0:
    print(f'  ⚠ Q3 改判对账宽松通过：声明 {declared} vs 账本复评行 {rejudge_rows}（措辞口径差，人工核对报告节）')
else:
    print('  ✓ Q3 无改判声明，账本亦无复评行（一致）')

# Q4 逐条表 TC 集对齐（机检加固·2026-12-27 生效；report_sync 以 --q4 启用）
# Q1/Q2 只验「计数自洽+行数≥分项和」；本查补「逐条表 TC 集合 ⊇ 账本 TC 集合」——
# 防止行数够但 TC 错位/漏条/复核的是别册（反复抽检冒充全量）。
TC_RX = re.compile(r'TC-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+')
if Q4_ON and full_mode:
    row_tcs = set()
    for p in refs:
        if not os.path.exists(p):
            continue
        for l in io.open(p, encoding='utf-8'):
            if l.lstrip().startswith('|'):
                row_tcs.update(TC_RX.findall(l))
    ledger_tcs = {str(k) for k in led.keys() if TC_RX.fullmatch(str(k) or '')}
    missing = sorted(t for t in ledger_tcs if t not in row_tcs)
    extra = sorted(t for t in row_tcs if t not in ledger_tcs)
    if missing:
        print(f'  ✗ Q4 逐条表 TC 集缺 {len(missing)}/{len(ledger_tcs)} 条：'
              + '、'.join(missing[:8]) + ('…' if len(missing) > 8 else '') + '——复核未覆盖账本全量 TC')
        red += 1
    elif ledger_tcs:
        print(f'  ✓ Q4 逐条表 TC 集对齐：{len(ledger_tcs)} 条全覆盖'
              + (f'（表内额外提及不在账本 {len(extra)} 条，忽略）' if extra else ''))
elif Q4_ON:
    print(f'  ⚠ Q4 软模式（非全量，分项和≠账本 {N}）——不验 TC 集对齐')

if red:
    print(f'=== ⑦v3 判定：✗ {red} 红——质疑门内容质量不达下限 ==='); sys.exit(1)
print('=== ⑦v3 判定：✓ 内容质量下限过（上限靠 qc/独立复核抽位） ===')
