# -*- coding: utf-8 -*-
"""report_sync.py — 执行账本 → 测试报告自动汇总/校验脚本（交付物规范 v1.17 §20.2/§20.3/§20.10 落地工具）
用法: python report_sync.py <账本.json> <报告.md> [轮次名] [--timeline <timeline.jsonl> | --timeline-id <册名>]
自动生成/校验：1.2 四态数字、模块表、环比辅助（按账本 ts 日期分桶）；结构校验（三段式四关键节+轮次块12字段）。
硬校验：①文件时间戳 ②收尾声明行 ④回写台账 ⑤批次行配对（细则§十五） ⑥失败用例专项报告存在性+逐条对账（交付物§20.10，2026-11-17 立；2026-12-25 扩至 FAIL+SUSPEND）⑦质疑门节存在性（执行质疑标准 v1.3，2026-11-18 立：双账本节或降级声明，生效后新轮适用）。
⑧PASS 即沉淀（分层执行模式·细则§十四，2026-11-09 拍板；2026-12-08 00:00 后新轮生效；2026-12-25 续轮3 门禁补口 B-2）：账本每个终态 PASS 的 TC 须同时满足「有 spec 文件 ∧ pw_layered/ledger.jsonl 有该 TC 实跑记录且末次=通过」才算已沉淀（壳/薄壳按不沉淀计）；不沉淀的须在报告 A3「不沉淀」表逐条登记并带有权方豁免「豁免：<复核人>（有权方）＋日期（YYYY-MM-DD）＋原因（≥4字）」——复核人＝实际复核/拍板该批的人（谁复核谁授权），日期＝其拍板日期；模板句/缺日期/原因空白＝红，禁整批一句话豁免。
复测行（细则§十七）：同 TC id 末次覆盖=终态对账不双计；retest 标记条目额外披露 PASS(复测)/挂起待复验数。
每轮测试收尾必跑本脚本（usecase-executor §6.9 收尾工序）；数字不一致或结构缺节均禁止收尾。
硬⑨ 时间线机检（2026-12-23 用户拍板·《计时与时间线规范》§十二.4 挂点）：给出 --timeline <时间线jsonl> 或 --timeline-id <册名> 时调 timeline_check.py <时间线> --ledger <本轮账本> --upto run，退出码非 0 即红（生效时刻 2026-12-23 13:30，此前历史轮豁免）。
硬⑩ 非 PASS 用户复核对账（2026-12-25 用户拍板·《执行反馈闭环标准》§十六；v1.13 便利化扩校；v1.14 用例全量数据扩校；v1.15 顺序扩校）：全部非 PASS 终态逐 TC 须有测试报告附A-1《本轮待复核清单》固定 10 列行（序号/TC编号/标题/P级/终态/复核状态/复核材料/建议分流/复核记录/说明），且清单复核状态与附B互证：待复核条不得已有有效拍板行、非待复核条须有有效拍板行（`复核人：…｜日期：YYYY-MM-DD｜结论：…`，结论为§16.5 枚举且与终态匹配）；**`建议分流` 必填＝枚举同词或 `待判`（待判须说明列写原因）、`复核材料` 指针前缀必对（FAIL/SUSPEND＝`失败用例报告#`，其余＝`A2-复核卡#`）**；**v1.14/v1.15（2026-12-26 用户拍板「复核的数据中需要加上用例的所有数据」＋「先展示用例数据，再展示当前用例状态」）：非 FAIL/SUSPEND 的 A2-复核卡须含「用例全量数据」块（逐字取自用例册正本：前置条件/操作步骤/预期结果/判断依据/测试方法）且顺序须在「复核状态」之前（用例数据置顶→当前状态）；FAIL/SUSPEND 由硬⑥同口径校验失败卡（用例数据须在「缺陷归类」之前）**；缺行/表头不符/状态不一致=红（生效时刻 2026-12-25 14:30，历史轮豁免）。
硬⑦v4 质疑门计时留痕（机检加固·2026-12-27 00:00 生效）：生效后收尾且非「质疑门降级」轮，时间线须带合法 exreview begin/end（actor=usecase-execution-challenger、时长>0、artifact 非空且 end 不早于账本最新落账）；缺失=红。
硬⑪ 独立质检放行指针（机检加固·2026-12-27 00:00 生效）：报告宣称放行/质检绿/复检放行时，附C 须有 `**独立质检结论**：放行｜报告：`<质检报告>.md`｜红 0／黄 N／绿 N｜日期 YYYY-MM-DD` 机检行、报告文件存在且含阳性放行、时间线有合法 qc 段；缺失/红>0/不放行=红。未宣称放行不适用。
"""
import json, sys, io, re, os, datetime
from collections import Counter
try: sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception: pass

_argv = list(sys.argv[1:])
_timeline_arg = ''
_timeline_id = ''
_keep_argv = []
_ai = 0
while _ai < len(_argv):
    _a = _argv[_ai]
    if _a == '--timeline' and _ai + 1 < len(_argv):
        _timeline_arg = _argv[_ai + 1]; _ai += 2; continue
    if _a.startswith('--timeline='):
        _timeline_arg = _a.split('=', 1)[1]; _ai += 1; continue
    if _a == '--timeline-id' and _ai + 1 < len(_argv):
        _timeline_id = _argv[_ai + 1]; _ai += 2; continue
    if _a.startswith('--timeline-id='):
        _timeline_id = _a.split('=', 1)[1]; _ai += 1; continue
    _keep_argv.append(_a); _ai += 1
sys.argv = [sys.argv[0]] + _keep_argv
if len(sys.argv) < 3:
    print('用法: python report_sync.py <账本.json> <报告.md> [轮次名] [--timeline <timeline.jsonl> | --timeline-id <册名>]')
    sys.exit(2)

ledger = sys.argv[1]
report = sys.argv[2]
round_name = sys.argv[3] if len(sys.argv) > 3 else '本轮'
HARDEN_TS = '2026-12-27 00:00'   # 机检加固（硬⑦v4/硬⑪/gate_quality Q4）生效时刻（北京时间；UTC 行按保守口径）


def _load_ledger(p):
    """账本两种格式都认：JSON 数组（pw_runner/回归器产出）与 JSONL（一行一条；手写轮、AI 首跑轮常见）。
    2026-11-26 实证：快运税务信息维护的账本是 JSONL，此前本脚本一跑即崩（Extra data），等于该需求收尾校验从未真正运行——
    账本格式不应成为绕过收尾校验的理由。字段名也做归一：id/tc、status/verdict。"""
    txt = io.open(p, encoding='utf-8-sig').read()
    try:
        r0 = json.loads(txt)
        return r0 if isinstance(r0, list) else [r0]
    except ValueError:
        rows = []
        for ln in txt.split('\n'):
            ln = ln.strip()
            if not ln:
                continue
            try:
                o = json.loads(ln)
            except ValueError:
                continue   # 批次行（run_start/run_end）或坏行：不是用例行
            if isinstance(o, dict):
                rows.append(o)
        if not rows:
            raise ValueError('账本既不是 JSON 数组也解析不出 JSONL 用例行：' + os.path.basename(p))
        return rows


def _norm_row(x):
    """字段名归一（不改原值）：tc/tc_id/case_id→id、verdict→status（"PASS（放行）"这类带括注的取首词）
    2026-12-11 实证：R11 新写入的 JSONL 行只有 tc_id、无 tc/id，本脚本此前直接 KeyError 崩掉
    2026-12-14 实证：账本重导出后 54 行 tc 为空、只有 case_id（经纬度导出器口径漂移），
    而 tc 键存在但值为空时上面的 get(k) 判空继续找下一个才对——case_id 必须一并纳入候选，
    ——账本字段名差异同样不该成为绕过收尾校验的理由。"""
    if 'id' not in x:
        for k in ('tc', 'tc_id', 'case_id'):
            if x.get(k):
                x['id'] = str(x[k]); break
    if 'status' not in x and 'verdict' in x:
        v = str(x['verdict'])
        x['status'] = v.split('（')[0].split('(')[0].strip()
    return x


def _review_state(x):
    """复核/对账用状态归一（不改原值）：去掉括注、兼容中文别名，PASS(复测) 归 PASS。"""
    s = str(x.get('status') or x.get('verdict') or '').strip()
    s = re.split(r'[（(]', s)[0].strip().upper()
    return {
        '未执行': 'NOT_EXECUTED', 'NOT_EXECUTED': 'NOT_EXECUTED', 'NOTEXECUTED': 'NOT_EXECUTED',
        '受阻': 'BLOCKED', '阻塞': 'BLOCKED', 'BLOCKED': 'BLOCKED',
        '挂起': 'SUSPEND', '待复验': 'SUSPEND', 'SUSPEND': 'SUSPEND',
        '观察': 'OBSERVE', '观察项': 'OBSERVE', 'OBSERVE': 'OBSERVE',
        '通过': 'PASS', '失败': 'FAIL',
    }.get(s, s)


r = [_norm_row(x) for x in _load_ledger(ledger)]
# 2026-12-17 修（质检 Q5）：JSONL 账本里的批次行 run_start/run_end（kind/type=run_start，无 id）经 _load_ledger
# 读出后无 id，见下循环 x['id'] 直接 KeyError 崩掉（此前生产方跑在 JSON 数组上未暴露）。
# 批次行不是用例行：过滤掉并显式打印行数，避免「跑不起来=校验等于没做」。
_batch_rows = [x for x in r if not (x.get('id') or x.get('tc') or x.get('tc_id') or x.get('case_id'))]
r = [x for x in r if (x.get('id') or x.get('tc') or x.get('tc_id') or x.get('case_id'))]
if _batch_rows:
    print(f'（账本批次行 {len(_batch_rows)} 条无 TC 编号，已跳过不计入用例行）')
seen = {}
for x in r: seen[x['id']] = x
# R 后缀复验证据条归并：仅当 R 条与基条**双 PASS**（纯复验确认，无四态信息损失）才不计数
# （TC-ADD-34R 复验载体=归并；TC-ADD-175R 探针=OBSERVE 正式四态条目，保留计数）
base_ids = set(seen.keys())
merged = []
for k in list(seen.keys()):
    m = re.match(r'^(TC-[A-Z]+-\d+)R$', k)
    if m and m.group(1) in base_ids and seen[k].get('status') == 'PASS' and seen[m.group(1)].get('status') == 'PASS':
        merged.append(k); seen.pop(k)
if merged: print(f'（归并复验证据条 {len(merged)} 条不计数: {", ".join(sorted(merged))}）')
tot = Counter(x['status'] for x in seen.values())
N = len(seen)

# 复测行披露（细则§十七，2026-11-17 立：同 id 末次覆盖；retest 标记条目单列，不计新四态）
_rt_pass = [x for x in seen.values() if x.get('retest') and x.get('status') == 'PASS']
_rt_pend = [x for x in seen.values() if x.get('retest') and x.get('status') == 'SUSPEND']
if _rt_pass or _rt_pend:
    print(f'（复测轮披露：PASS(复测) {len(_rt_pass)} 条／挂起·待复验 {len(_rt_pend)} 条——判定标准§5.1，两轮证据见失败用例报告）')

# 账本最新落账日期（用于收尾声明校验）
# 2026-12-14 实证：平台价格册的账本行用 at（UTC Z）而非 ts，此前只认 ts 会跌进"文件 mtime 兜底"分支
# ——重新导出账本（内容未变、只是重写文件）就会被判"存在未收尾执行轮"假红。故按 ts → at 顺序取。
max_ts = max((x.get('ts') or x.get('at') or '') for x in seen.values()) if seen else ''
# 账本行不带时间戳时不能默认“生效前”（空串比任何生效时刻都小＝⑥⑦⑧全部被豁免，静默放行）——
# 2026-11-26 实证：快运税务信息维护账本行无 ts 字段。改用账本文件修改时间兜底（北京时间），并如实标明依据。
_TS_SRC = '账本行 ts/at'
if not max_ts:
    max_ts = datetime.datetime.fromtimestamp(os.path.getmtime(ledger)).strftime('%Y-%m-%dT%H:%M:%S')
    _TS_SRC = '账本文件修改时间（账本行无 ts/at 字段）'
max_day = max_ts[:10]

print(f'=== 账本汇总（{ledger} · {round_name}）===')
print(f'总计 {N} 条')
for k in ['PASS', 'FAIL', 'BLOCKED', 'SUSPEND', 'OBSERVE']:
    if tot.get(k): print(f'  {k}: {tot[k]} ({tot[k]/N*100:.1f}%)')
pct = tot['PASS'] / N * 100
print(f'实质通过率 {pct:.1f}%')
can_test = N - tot['OBSERVE'] - tot['SUSPEND']
print(f'可测条 {can_test}（剔除失效 {tot["OBSERVE"]}+挂起 {tot["SUSPEND"]}）→ 可测通过率 {tot["PASS"]/can_test*100:.1f}%' if can_test else '无可测条')

# 分模块
ch = {}
for tid, x in seen.items():
    if tid.startswith('TC-'):
        ch.setdefault(tid.split('-')[1], Counter())[x['status']] += 1
print('\n=== 分模块 ===')
for c in sorted(ch):
    d = ch[c]
    print(f'  {c:6s} {sum(d.values()):3d}条 P{d["PASS"]:3d} F{d.get("FAIL",0)} B{d.get("BLOCKED",0)} S{d.get("SUSPEND",0)} O{d.get("OBSERVE",0)}')

# 环比辅助：按账本 ts 日期分桶（供人工填 1.2 环比行与轮次块"环比"字段，禁手编造）
if any(x.get('ts') for x in seen.values()):
    day = {}
    for x in seen.values():
        d = (x.get('ts') or '')[:10]
        if d: day.setdefault(d, Counter())[x['status']] += 1
    print('\n=== 环比辅助（按账本 ts 日期分桶 · 供填 1.2 环比行/轮次块环比字段）===')
    cum = 0
    for d in sorted(day):
        dd = day[d]
        cum += dd['PASS']
        print(f'  {d}: 落账 P{dd["PASS"]} F{dd.get("FAIL",0)} O{dd.get("OBSERVE",0)} S{dd.get("SUSPEND",0)} （累计PASS≈{cum}，注=同条多轮以末次落账日计）')

md = io.open(report, encoding='utf-8').read()

# ===== 硬校验①：文件时间戳（客观信号，无法绕过）=====
# 账本 mtime 晚于报告 mtime = 执行后报告未同步 → 本轮收尾未完成
print('\n=== 收尾状态校验（硬）===')
close_ok = True
lt = os.path.getmtime(ledger); rt = os.path.getmtime(report)
lag_min = (lt - rt) / 60
if lt > rt:
    close_ok = False
    print(f'  ✗ 账本更新时间晚于报告 {lag_min:.0f} 分钟——本轮执行后报告未同步，收尾未完成！')
else:
    print(f'  ✓ 报告不落后于账本（报告较账本新 {(rt-lt)/60:.0f} 分钟）')

# ===== 硬校验②：收尾声明行 vs 账本最新落账日 =====
# 报告头部声明行「> 最后收尾：第 N 轮 · {轮次名} · {YYYY-MM-DD}」（§20.2 每轮必更）
# 声明日期 < 账本最新落账日期 = 有执行未收尾（即使数字碰巧一致也拦）
m3 = re.search(r'> \*\*最后收尾\*\*：第 (\d+) 轮 · (.+?) · (\d{4}-\d{2}-\d{2})', md)
if m3:
    decl_day = m3.group(3)
    if max_day and decl_day < max_day:
        close_ok = False
        print(f'  ✗ 收尾声明日期{decl_day}（第{m3.group(1)}轮）早于账本最新落账{max_day}——存在未收尾执行轮（若格式含全角括号等修饰导致解析异常，先核对声明行原文）')
    else:
        print(f'  ✓ 收尾声明=第{m3.group(1)}轮 {decl_day} ≥ 账本最新落账 {max_day}')
else:
    close_ok = False
    print('  ✗ 报告头部缺「> **最后收尾**：第 N 轮 · 轮次名 · 日期」声明行（§20.2 每轮必更）')

# 报告数字校验：1.2 四态表与本汇总比对（PASS/OBSERVE/SUSPEND 三态+合计，2026-11-13 质检 R3 扩）
print(f'\n=== 报告数字校验 ===')
ok_all = True
def _row(pat, label, actual):
    global ok_all
    m = re.search(pat, md)
    if not m:
        print(f'{label} 未找到数字行'); ok_all = False; return
    v = int(m.group(1)); ok = (v == actual); ok_all &= ok
    print(f'{label}={v}，账本={actual} → {"✓ 一致" if ok else "✗ 不一致！必须更新报告"}')
# 2026-11-14 兼容历史版式（某册报告§1.1曾为「PASS 系 N 条（x%）」两列指标表）：PASS 允许「系」尾注+数字后非*字符；OBSERVE/SUSPEND 行缺失=软跳过（该态计0仅提示），避免历史报告误红
# 2026-11-14 二补：数字校验限定在§一（总进度节，至§二执行轮次前），防误抓他节同名行；合计行区域缺失=软跳过
_sec = re.split(r'^## 二、执行轮次', md, flags=re.M)[0]
_sec = (_sec.split('## 一、总进度') or [''])[-1] if '## 一、总进度' in _sec else _sec
md_num = _sec if _sec else md
m_p = re.search(r'\| \*\*PASS(?:\s*系)?\*\* \| \*\*(\d+)', md_num)
if m_p:
    ok = int(m_p.group(1)) == tot['PASS']; ok_all &= ok
    print(f"1.2/1.1 PASS={m_p.group(1)}，账本={tot['PASS']} → {'✓ 一致' if ok else '✗ 不一致！必须更新报告'}")
else:
    print('1.2 四态表 PASS 未找到数字行'); ok_all = False
for pat, label, actual in [(r'\|\s*OBSERVE \| (\d+) \|', '1.2 四态表 OBSERVE', tot['OBSERVE']), (r'\|\s*SUSPEND \| (\d+) \|', '1.2 四态表 SUSPEND', tot['SUSPEND'])]:
    mm = re.search(pat, md_num)
    if mm:
        ok2 = int(mm.group(1)) == actual; ok_all &= ok2
        print(f'{label}={mm.group(1)}，账本={actual} → {"✓ 一致" if ok2 else "✗ 不一致！"}')
    else:
        print(f'{label} 行未找到（历史版式无该态行）→ 跳过（账本该态 {actual} 条）')
m2 = re.search(r'\| \*\*合计\*\* \| \*\*(\d+)\*\*', md_num)
if m2:
    ok = int(m2.group(1)) == N
    ok_all &= ok
    print(f'1.2 合计={m2.group(1)}，账本={N} → {"✓ 一致" if ok else "✗ 不一致！"}')

# 结构校验（三段式冻结模板 v1.16 §20.2）：四关键节 + 轮次块 12 字段
print('\n=== 结构校验（三段式冻结模板）===')
struct_ok = True
for sec, pat in [('一、总进度', r'^## 一、总进度'), ('二、执行轮次', r'^## 二、执行轮次'),
                 ('附、支撑数据', r'^## 附、支撑数据'), ('附A 余项清单', r'^## 附A、'),
                 ('附B 拍板台账', r'^## 附B、')]:
    hit = re.search(pat, md, re.M)
    if not hit: struct_ok = False
    print(f'  {"✓" if hit else "✗ 缺失！"} {sec}')
blocks = re.findall(r'^### 第 .* 轮.*$', md, re.M)
FIELDS = ['做了什么', '做了多久', '环比', '解决了什么', '有什么问题', '缺陷单变化',
          '需求变更', '系统实现', '用例问题', '拍板记录', '剩什么问题', '为何只做这些']
print(f'  轮次块数={len(blocks)}')
# 轮次顺序单调递增检查（2026-11-14 质检Y5：移位/重复漏网盲区；R5修复=取行首"第 N 轮"数字组）
seq = [int(x) for x in re.findall(r'^### 第 (\d+) 轮', md, flags=re.M)]
if seq != sorted(seq) or len(set(seq)) != len(seq):
    print(f'  ✗ 轮次顺序异常：{seq}（须单调递增且不重复）')
    struct_ok = False
else:
    print(f'  ✓ 轮次顺序单调递增：{seq}')
# 逐块校验 12 字段
parts = re.split(r'^### 第 .* 轮.*$', md, flags=re.M)[1:]
for i, part in enumerate(parts, 1):
    nxt = re.split(r'^### 第 .* 轮.*$|^## ', part, flags=re.M)[0]
    missing = [f for f in FIELDS if not re.search(r'^\| ' + f, nxt, re.M)]
    if missing:
        struct_ok = False
        print(f'  ✗ 第{i}块缺字段: {"、".join(missing)}')
print(f'  {"✓ 全部轮次块 12 字段齐" if struct_ok else "✗ 存在缺字段轮次块"}')

# ===== 硬校验④：回写台账 pending 残留（2026-11-13 立，跨需求质检 17 红根治）=====
# 拍板产生回写义务必须登记 writeback_pending.jsonl；残留 pending = 有拍板未落地 = 禁收尾。
# 台账位置：账本同目录（缺省）或正本同名分章目录；两处都无文件时视为该册尚未启用台账（黄提示不拦）。
print('\n=== 回写台账校验（硬④）===')
wb_pending_n = 0
# 2026-12-14 修：原两候选路径均错（①账本常在 exec_ledger/ 子目录，取 dirname 少一层；
# ②分章目录名不可由报告名机械推导——本册是「平台价格分章」，推导成「…_11.30分章」）。
# 假绿风险：找不到台账只打黄警告，判定区仍报「回写台账 ✓ 清零」。改为自账本目录向上逐级回退查找。
wb_candidates = []
_d = os.path.dirname(os.path.abspath(ledger))
for _ in range(4):
    wb_candidates.append(os.path.join(_d, 'writeback_pending.jsonl'))
    _nd = os.path.dirname(_d)
    if _nd == _d:
        break
    _d = _nd
wb_found = next((p for p in wb_candidates if os.path.exists(p)), None)
if wb_found is None:
    print(f'  ⚠ 未找到 writeback_pending.jsonl（已自账本目录上溯 4 层查找：{os.path.dirname(os.path.abspath(ledger))}）；'
          f'本册台账未建档——新册首轮回填建档，老册下次拍板前必须建档')
else:
    wbl = []
    for line in io.open(wb_found, encoding='utf-8'):
        line = line.strip()
        if line:
            try: wbl.append(json.loads(line))
            except Exception: print(f'  ✗ 台账行解析失败: {line[:50]}'); wb_pending_n += 1
    # 2026-11-14：与 writeback_check 统一豁免口径——pending=有意挂账（拍板/等回写通知/XMind重出），降黄不红；
    # 红=行解析失败（done 锚点细验在 writeback_check）
    pend = [x for x in wbl if x.get('status') == 'pending']
    if wb_pending_n:
        print(f'  ✗ 回写台账解析失败 {wb_pending_n} 行——禁收尾！')
    elif pend:
        print(f'  ⚠ {wb_found}：done {sum(1 for x in wbl if x.get("status")=="done")} 条 / pending {len(pend)} 条挂账（拍板豁免待回写通知，非禁收尾；细验锚点请跑 writeback_check.py）')
    else:
        print(f'  ✓ {wb_found}：done {sum(1 for x in wbl if x.get("status")=="done")} 条 / pending 0（细验锚点请跑 writeback_check.py）')

# ===== 硬校验⑤：执行批次行配对（执行细则 §十五 v1.11，2026-11-16 拍板"每轮计时"）=====
# pw_runner 每轮必落 run_start/run_end 批次行（含中途终止轮）；起而不终/终而无起/生效后新轮无批次行 = 红。
# 生效时刻之后的历史轮豁免（此前无批次行=合规，报告标"未计时"即可，禁编造）。
print('\n=== 批次行配对校验（硬⑤ · 细则§十五 v1.11）===')
batch_ok = True


def _runner_root():
    """回归器（pw_layered）运行位：优先公司配置 paths.接口执行根，其次 paths.执行工具 下的 pw_layered，
    最后才退回「本脚本旁边的 pw_layered」。2026-11-26 实证：公司包/jt_exec/pw_layered 是 11-16 搬迁留下的旧副本
    （无 ledger、无 specs），按「旁边」找会让硬⑤在本机永远走「未找到，软跳过」——检查形同虚设。"""
    cands = []
    try:
        cfg = None
        env = os.environ.get('AGENT_COMPANY_JSON')
        if env and os.path.isfile(env):
            cfg = io.open(env, encoding='utf-8').read()
        if cfg is None:
            here = os.path.dirname(os.path.abspath(__file__))            # …/公司包/jt_exec
            for p in (os.path.join(here, 'agent-company.json'),           # …/公司包/jt_exec/
                      os.path.join(os.path.dirname(here), 'agent-company.json')):   # …/公司包/
                if os.path.isfile(p):
                    cfg = io.open(p, encoding='utf-8').read()
                    break
        if cfg:
            paths = (json.loads(cfg).get('paths') or {})
            if paths.get('接口执行根'):
                cands.append(paths['接口执行根'])
            if paths.get('执行工具'):
                cands.append(os.path.join(paths['执行工具'], 'pw_layered'))
    except Exception:
        pass
    cands.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pw_layered'))
    for c in cands:
        if c and os.path.isfile(os.path.join(c, 'ledger.jsonl')):
            return c
    return cands[-1]


_RUNNER_ROOT = _runner_root()
_runner_ledger = os.path.join(_RUNNER_ROOT, 'ledger.jsonl')


def _agent_root():
    """定位 Agent本体：脚本在 jt_chrome / 公司包/jt_exec 两种运行位都能找到。"""
    here = os.path.dirname(os.path.abspath(__file__))
    d = here
    for _ in range(6):
        for cand in (os.path.join(d, 'Agent本体'), os.path.join(d, 'agentqa_test', 'Agent本体')):
            if os.path.isdir(cand):
                return cand
        nd = os.path.dirname(d)
        if nd == d:
            break
        d = nd
    return ''


RULE_TS = '2026-11-16 12:00'   # 批次行纪律生效时刻（本节落地时点，北京时间）
# 2026-12-17 修（质检 Q5·硬⑤软跳过）：原硬⑤只看 pw_layered/ledger.jsonl（回归器运行位），
# 本机环境无该文件 → 永远打一行 ⚠ 软跳过、判定区仍报「批次行 ✓ 配对齐」——等于没验。
# 兜底：运行位不存在时，改验「本次账本自身」的批次行（kind=run_start/run_end，run_id 配对），
# 并在输出里显式写明验的是哪份账本，不再以「软跳过」充数。
_runner_src = _runner_ledger if os.path.exists(_runner_ledger) else ledger
print(f'  （批次行校验数据源：{_runner_src}' + ('；回归器运行位 ledger.jsonl 不在本机，改验本次账本自身批次行）' if _runner_src == ledger else '）'))
if not os.path.exists(_runner_src):
    print(f'  ⚠ 未找到 {_runner_src}（非正本运行位？软跳过）')
else:
    starts, ends, item_dt = {}, {}, {}
    for line in io.open(_runner_src, encoding='utf-8'):
        line = line.strip()
        if not line:
            continue
        try:
            row = json.loads(line)
        except Exception:
            continue
        if row.get('type') == 'run_start' or row.get('kind') == 'run_start':
            starts[row.get('runId') or row.get('run_id')] = row
        elif row.get('type') == 'run_end' or row.get('kind') == 'run_end':
            ends[row.get('runId') or row.get('run_id')] = row
        elif (row.get('runId') or row.get('run_id')) and (row.get('ts') or row.get('at')):
            try:   # 逐条 ts=UTC ISO → 北京时刻（与批次行同口径）
                dt = datetime.datetime.fromisoformat(str(row.get('ts') or row.get('at')).replace('Z', '+00:00'))
                bj = (dt + datetime.timedelta(hours=8)).strftime('%Y-%m-%d %H:%M')
                item_dt.setdefault(row.get('runId') or row.get('run_id'), bj)
            except ValueError:
                pass
    no_end = [k for k in starts if k not in ends]
    orphan_end = [k for k in ends if k not in starts]
    no_batch = {k: d for k, d in item_dt.items() if k not in starts and d >= RULE_TS}
    if no_end:
        batch_ok = False
        shown = ', '.join(sorted(no_end)[:5]) + ('…' if len(no_end) > 5 else '')
        print(f'  ✗ {len(no_end)} 个 run_start 无配对 run_end（中途终止也必须落）：{shown}')
    if orphan_end:
        batch_ok = False
        print(f'  ✗ 孤儿 run_end（无 run_start 配对）：{", ".join(sorted(orphan_end)[:5])}')
    if no_batch:
        batch_ok = False
        shown = ', '.join(sorted(no_batch)[:5]) + ('…' if len(no_batch) > 5 else '')
        print(f'  ✗ {len(no_batch)} 个生效后新轮（≥{RULE_TS}）无 run_start 批次行（漏记=执行工序违规）：{shown}')
    if batch_ok:
        _n_other = len(ends) - sum(1 for r in ends.values() if r.get('endKind') == 'normal')
        print(f'  ✓ {len(starts)} 对批次行全配对（endKind normal {len(ends)-_n_other}/其他 {_n_other}）；'
              f'生效前历史轮组 {sum(1 for d in item_dt.values() if d < RULE_TS)}（无批次行=合规，报告标"未计时"）')

# ===== 用例全量数据块校验（闭环§16.8；2026-12-26 用户拍板「复核的数据中需要加上用例的所有数据」）=====
_FC_KEYS = ('用例全量数据', '前置条件', '操作步骤', '预期结果', '判断依据', '测试方法')


def _fullcase_missing(text, anchor_pat, later_key=None):
    """卡片锚点定位到下一标题之间的块内，须含「用例全量数据」＋五字段，且先于 later_key（当前状态字段）；返回缺失说明（空=齐全）。"""
    m = re.search(anchor_pat, text)
    if not m:
        return '缺卡片锚点'
    nxt = re.search(r'(?m)^#{1,6}\s', text[m.end():])
    blk = text[m.start():m.end() + nxt.start()] if nxt else text[m.start():]
    lack = [k for k in _FC_KEYS if k not in blk]
    if lack:
        return '缺 ' + '/'.join(lack)
    if later_key and later_key in blk and blk.find('用例全量数据') > blk.find(later_key):
        return '顺序错（用例全量数据须在「%s」前）' % later_key
    return ''


# ===== 硬校验⑥：失败用例专项报告（交付物 §20.10，2026-11-17 立）=====
# 生效时刻后收尾的轮次且账本含终态 FAIL → 失败用例报告必须存在（报告路径中缀替换派生），
# 且账本每个终态 FAIL 的 TC 编号须在报告中有对应卡片；无 FAIL／生效前历史轮＝豁免（历史不补录）。
print('\n=== 失败用例报告校验（硬⑥ · 交付物§20.10）===')
fr_ok = True
RULE6_TS = '2026-11-17 20:00'   # 硬⑥生效时刻（本节落码时点，北京时间）
_norm_max = (max_ts or '')[:16].replace('T', ' ')
_fr_need = {k: x for k, x in seen.items() if _review_state(x) in ('FAIL', 'SUSPEND')}
_fr_fail_n = sum(1 for x in seen.values() if _review_state(x) == 'FAIL')
_fr_susp_n = sum(1 for x in seen.values() if _review_state(x) == 'SUSPEND')
if not _fr_need:
    print('  ✓ 本轮无终态 FAIL/SUSPEND——失败用例报告不适用（无失败条不出，§20.10 第2条）')
elif _norm_max < RULE6_TS:
    print(f'  ⚠ 生效前历史轮（账本最新落账 {_norm_max} < {RULE6_TS}；依据＝{_TS_SRC}）→ 豁免不追溯（历史不补录）')
elif '_测试报告_' not in os.path.basename(report):
    print('  ⚠ 报告命名不含「_测试报告_」中缀，失败报告路径不可派生 → 软跳过（人工核对§20.10）')
    fr_ok = True
else:
    fr_path = report.replace('_测试报告_', '_失败用例报告_')
    if not os.path.exists(fr_path):
        fr_ok = False
        print(f'  ✗ 缺失败用例报告：{os.path.basename(fr_path)}（本轮终态 FAIL {_fr_fail_n} 条/SUSPEND {_fr_susp_n} 条，§20.10 要求生成，禁收尾）')
    else:
        fr_md = io.open(fr_path, encoding='utf-8').read()
        _missing = []
        _fc_bad = []
        for tid, x in seen.items():
            if _review_state(x) not in ('FAIL', 'SUSPEND'):
                continue
            if not re.search(re.escape(str(tid)) + r'(?!\d)', fr_md):   # TC 编号完整词匹配，防前缀误中
                _missing.append(str(tid))
                continue
            _lack = _fullcase_missing(fr_md, r'(?m)^#{2,6}\s[^\n]*' + re.escape(str(tid)) + r'(?![A-Za-z0-9_-])', '缺陷归类')
            if _lack:
                _fc_bad.append(f'{tid}（{_lack}）')
        if _missing:
            fr_ok = False
            shown = ', '.join(_missing[:5]) + ('…' if len(_missing) > 5 else '')
            print(f'  ✗ 失败用例报告缺 {len(_missing)}/{len(_fr_need)} 个终态 FAIL/SUSPEND 条目卡片：{shown}')
        elif _fc_bad:
            fr_ok = False
            print(f'  ✗ 失败用例报告 {len(_fc_bad)}/{len(_fr_need)} 张失败卡缺「用例全量数据」块（闭环§16.8·v1.14）：' + '；'.join(_fc_bad[:5]) + ('…' if len(_fc_bad) > 5 else ''))
        else:
            print(f'  ✓ {os.path.basename(fr_path)} 存在，账本终态 FAIL {_fr_fail_n} 条/SUSPEND {_fr_susp_n} 条逐条对上，失败卡「用例全量数据」置顶且五字段齐全（§20.10·§16.8 v1.15）')

# ===== 硬校验⑦：质疑门节存在性（执行质疑标准 v1.3 · executor §6.95，2026-11-18 用户拍板"要"）=====
# 生效时刻后收尾的轮次：报告必须含「双账本/质疑门」结论节（execution-challenger 输出），
# 或含「质疑门降级」声明（§6.95 纯复测单条增量轮豁免口径）；两者皆无 = 没过判定质疑门 = 禁收尾。
# 生效前历史轮豁免不追溯（老报告无此节=合规）；本查只验节存在性，节内容质量由 qc/质疑方人工补位（机检是下限）。
print('\n=== 质疑门节校验（硬⑦ · 执行质疑标准 v1.3）===')
gate_ok = True
RULE7_TS = '2026-11-18 02:00'   # 硬⑦生效时刻（本节落码时点，北京时间）
if _norm_max < RULE7_TS:
    print(f'  ⚠ 生效前历史轮（账本最新落账 {_norm_max} < {RULE7_TS}；依据＝{_TS_SRC}）→ 豁免不追溯（历史不补录）')
elif re.search(r'双账本|质疑门', md):
    _ptr = '质疑门' in (m3.group(0) if m3 else '') or '双账本' in (m3.group(0) if m3 else '')
    print(f'  ✓ 报告含质疑门/双账本结论节（判定口径以双账本为准，禁只报执行面原始过/败数）' + ('' if _ptr else '；建议「最后收尾」声明行附节指针'))
elif re.search(r'质疑门降级', md):
    print('  ✓ 含「质疑门降级」声明（§6.95 纯复测单条增量轮豁免口径）——降级轮仍须抽验+机检记录在案')
else:
    gate_ok = False
    print('  ✗ 报告缺质疑门/双账本结论节，也无「质疑门降级」声明——判定质疑门未过（executor §6.95：无指针=未收官，禁收尾）')

# ===== 硬⑦v2：轮次级覆盖校验（2026-11-20 立 · 质疑门补账整改②）=====
# 报告级存在性只防"从未有过"；本查防"出过一次就永久绿"（对客 R21 后 R22~R34 漏门实证）：
# 生效时刻（2026-11-18 02:00）后收尾的每个轮次块，须满足其一：
#   a) 轮次块内含质疑门/双账本标记；
#   b) 轮次块内含「质疑门降级」且同块含「抽验」——降级口收紧：自报降级必须附抽验记录（整轮降级须用户拍板字样）；
#   c) 报告存在「质疑门覆盖：」声明行（补账复核节声明覆盖的历史轮次，如 R1~R3）覆盖该轮号。
if _norm_max >= RULE7_TS:
    print('\n=== 质疑门轮次级覆盖校验（硬⑦v2 · 2026-11-20）===')
    _blocks = re.split(r'(?m)^###\s+', md)
    _cov_txt = ' '.join(re.findall(r'质疑门覆盖[：:][^\n]{0,120}', md))
    _cov_nums = set(int(x) for x in re.findall(r'第\s*(\d+)\s*轮', _cov_txt))
    for _a, _b in re.findall(r'(\d+)\s*[~～]\s*(\d+)', _cov_txt):
        _cov_nums.update(range(int(_a), int(_b) + 1))
    _uncovered = []
    for _blk in _blocks:
        _hm = re.match(r'第\s*(\d+)\s*轮[^\n]*?（[^）]*?(\d{4}-\d{2}-\d{2})', _blk)
        if not _hm:
            continue
        _rn, _rd = int(_hm.group(1)), _hm.group(2)
        if _rd < '2026-11-18' or _rn in _cov_nums:
            continue
        if re.search(r'双账本|质疑门', _blk):
            continue
        if '质疑门降级' in _blk and '抽验' in _blk:
            continue
        _uncovered.append(f'第{_rn}轮({_rd})')
    if _uncovered:
        gate_ok = False
        print('  ✗ 生效后轮次未过质疑门且无覆盖声明/合规降级：' + '、'.join(_uncovered) + '——禁收尾（补账=写质疑门覆盖声明行或逐轮出双账本节）')
    else:
        print('  ✓ 生效后全部轮次均有质疑门覆盖（块内标记/覆盖声明/附抽验降级三者其一）')

# ===== 硬⑦v3：质疑门内容质量机检（gate_quality · 2026-11-20 立·整改②延伸）=====
# 机检三查=计数自洽（分项和==合计==账本数）/逐条表对量（复核结果文件在案且 TC 行数≥分项和，抽查冒充全量=红）
# /改判对账（声明改判数==账本复评改判行数）。质量下限机器拦；上限仍靠 qc/独立复核抽位。
if _norm_max >= RULE7_TS and re.search(r'双账本|质疑门', md):
    import subprocess as _sp
    _gq = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gate_quality.py')
    if os.path.exists(_gq):
        _gq_cmd = [sys.executable, _gq, ledger, report]
        if _norm_max >= HARDEN_TS:
            _gq_cmd.append('--q4')
        _rc = _sp.run(_gq_cmd).returncode
        if _rc != 0:
            gate_ok = False
            print('  ✗ ⑦v3 gate_quality 红——质疑门内容质量不达下限（详见上方 gate_quality 输出）')

# ===== 硬⑧：PASS 即沉淀（分层执行模式 · 执行操作细则§十四，2026-11-09 用户拍板；2026-12-08 00:00 起生效）=====
# 账本每个终态 PASS 的 TC 须有以其 id 命名的 spec；无 spec 的须在报告 A3「不沉淀」表逐条登记，
# 并带有权方豁免「豁免：<复核人>（有权方）＋日期（YYYY-MM-DD）＋原因（≥4字）」；复核人＝实际复核/拍板该批的人（谁复核谁授权），日期＝其拍板日期。
# 2026-12-24 整改单 B：只写模板句、缺日期、原因空白或缺豁免＝红；禁整批一句话豁免。
print('\n=== spec 沉淀校验（硬⑧ · PASS 即沉淀）===')
dep_ok = True
RULE8_TS = '2026-12-08 00:00'
_EXEMPT_RE = re.compile(r'豁免\s*[:：]\s*([^（(：:；;，,\r\n]{2,30}?)\s*[（(]\s*有权方\s*[)）]')
_EXEMPT_DATE_RE = re.compile(r'20\d{2}(?:[-/.]\d{1,2}[-/.]\d{1,2}|年\d{1,2}月\d{1,2}日)')
_EXEMPT_NAME_BAD = ('待定', '待补', '待填', '待批', '待确认', '暂无', '未知', 'tbd', 'todo', 'xxx', 'n/a', '复核人', '有权方')
_EXEMPT_REASON_TEMPLATE = ('待回归轮沉淀', '待下轮沉淀', '待后续轮沉淀', '待补沉淀', '非永久豁免')


def _exempt_reviewer(reason):
    """返回豁免署名里的复核人；未署名/占位词返回 None（谁复核谁授权，不固定单个署名）。"""
    m = _EXEMPT_RE.search(reason or '')
    if not m:
        return None
    name = m.group(1).strip()
    if not (2 <= len(name) <= 30):
        return None
    low = name.lower()
    if low in _EXEMPT_NAME_BAD or any(x in low for x in ('待定', '待补', '待填', 'tbd', 'todo')):
        return None
    return name


def _is_exempt_nodel(reason):
    """不沉淀合规判据：复核人（有权方）署名＋日期＋真实原因（≥4字；模板句无效）。"""
    r = (reason or '').strip()
    if not _exempt_reviewer(r):
        return False
    m = _EXEMPT_RE.search(r)
    rest = r[m.end():]
    dm = _EXEMPT_DATE_RE.search(rest)
    if not dm:
        return False
    why = rest[dm.end():].strip(' ，,；;。:：＋+·-—')
    if len(why) < 4:
        return False
    if why in _EXEMPT_REASON_TEMPLATE:
        return False
    return True


if _norm_max < RULE8_TS:
    print(f'  ⚠ 生效前历史轮（账本最新落账 {_norm_max} < {RULE8_TS}；依据＝{_TS_SRC}）→ 豁免不追溯')
else:
    _spec_dir = os.environ.get('REPORT_SYNC_SPECS_DIR') or os.path.join(_RUNNER_ROOT, 'specs')
    _api_dir = os.path.join(_RUNNER_ROOT, 'api_specs')
    # 2026-12-25 续轮3 门禁补口 B-2：已沉淀 = spec 存在 ∧ 实跑台账该 TC 末次=通过；壳/薄壳按不沉淀计。
    _rledger = os.environ.get('REPORT_SYNC_RUNNER_LEDGER') or _runner_ledger
    _run_last = {}
    if os.path.exists(_rledger):
        try:
            for _ln in io.open(_rledger, encoding='utf-8'):
                _ln = _ln.strip()
                if not _ln:
                    continue
                try:
                    _o = json.loads(_ln)
                except ValueError:
                    continue
                _t = _o.get('tc') or _o.get('id')
                if isinstance(_t, str) and _t.startswith('TC-'):
                    _run_last[_t] = _o.get('status')
        except Exception as _e:
            dep_ok = False
            print(f'  ✗ 实跑台账读取失败：{_rledger}（{_e}）→ 全部按未沉淀计')
    else:
        dep_ok = False
        print(f'  ✗ 未找到实跑台账 {_rledger}（硬⑧ B-2：须 spec ∧ 台账末次=通过）→ 全部按未沉淀计')
    _spec_files = []
    _have = set()
    _idx = {}
    _idx_path = os.path.join(_spec_dir, '_spec_index.json')
    _scanned = False
    if os.path.isdir(_spec_dir):
        _scanned = True
        _spec_files = sorted(os.listdir(_spec_dir))
        if os.path.exists(_idx_path):
            try:
                _idx = json.load(io.open(_idx_path, encoding='utf-8')) or {}
            except Exception as _e:
                dep_ok = False
                print(f'  ✗ specs/_spec_index.json 解析失败：{_e}')
        # 优先按 spec 对象声明的 id 建索引（跨文件名风格）；失败时退回文件名含 TC 编号
        _probe = "const fs=require('fs');const d=process.argv[1];const out=[];for(const f of fs.readdirSync(d)){if(!/^spec_.*\\.js$/.test(f))continue;try{const s=require(require('path').join(d,f));if(s&&s.id)out.push(String(s.id))}catch(_){}}console.log(JSON.stringify(out))"
        try:
            import subprocess as _sp2
            _ro = _sp2.run(['node', '-e', _probe, _spec_dir], capture_output=True, timeout=120)
            _have.update(str(x) for x in json.loads(_ro.stdout.decode('utf-8', 'replace').strip() or '[]'))
        except Exception as _e:
            print(f'  ⚠ 脚本池对象扫描失败（{_e.__class__.__name__}）→ 使用文件名/索引兜底')
        for _f in _spec_files:
            if _f.endswith('.js'):
                _have.update(re.findall(r'TC-[A-Za-z0-9][A-Za-z0-9_-]*', _f))
    if os.path.isdir(_api_dir):
        _scanned = True
        for _root, _dirs, _files in os.walk(_api_dir):
            for _f in _files:
                if not _f.endswith('.api.spec.js'):
                    continue
                _m = re.match(r'^(TC-[A-Za-z0-9\-_]+?)(?:\.api\.spec)?\.api\.spec\.js$', _f)
                if _m:
                    _have.add(_m.group(1))
                else:
                    try:
                        _txt = io.open(os.path.join(_root, _f), encoding='utf-8').read()
                        _m2 = re.search(r"id\s*:\s*['\"](TC-[A-Za-z0-9\-_]+)['\"]", _txt)
                        if _m2:
                            _have.add(_m2.group(1))
                    except Exception:
                        pass
    if not _scanned:
        print('  ⚠ 未找到脚本池（pw_layered/specs、api_specs）——非本机运行位，软跳过（人工核对沉淀清单）')
    else:
        _nodel = {m.group(1): m.group(2).strip() for m in re.finditer(
            r'(?m)^\|\s*(TC-[A-Za-z0-9][A-Za-z0-9_-]*)\s*\|\s*不沉淀[^|]*\|\s*(.*?)\s*\|\s*$', md)}
        _done = {m.group(1): m.group(2).strip() for m in re.finditer(
            r'(?m)^\|\s*(TC-[A-Za-z0-9][A-Za-z0-9_-]*)\s*\|\s*已沉淀[^|]*\|\s*(.*?)\s*\|\s*$', md)}
        _pass_ids = sorted(i for i, x in seen.items() if x.get('status') == 'PASS' and str(i).startswith('TC-'))
        _skipped = sorted(i for i, x in seen.items() if x.get('status') == 'PASS' and not str(i).startswith('TC-'))
        if _skipped:
            print(f'  ⚠ 跳过 {len(_skipped)} 条非标准编号的 PASS（不在硬⑧口径内）：'
                  + '、'.join(_skipped[:5]) + ('…' if len(_skipped) > 5 else ''))
        _missing, _noreason, _badpath, _noexempt = [], [], [], []
        _shell = []
        _covered = _declared = 0
        for _tc in _pass_ids:
            _hit = None
            _missing_idx = None
            if _tc in _idx:
                _bn = os.path.basename(str(_idx[_tc]))
                if _bn in _spec_files:
                    _hit = _bn
                else:
                    _missing_idx = str(_idx[_tc])
            if not _hit and _tc in _have:
                _hit = _tc
            if not _hit and f'spec_{_tc}.js' in _spec_files:
                _hit = f'spec_{_tc}.js'
            if not _hit:
                _hit = next((f for f in _spec_files if _tc in f and f.endswith('.js')), None)
            if not _hit and _tc in _done:
                _p = re.search(r'[A-Za-z0-9_.\-/\\]+\.js', _done.get(_tc) or '')
                if _p and os.path.basename(_p.group(0)) in _spec_files:
                    _hit = os.path.basename(_p.group(0))
            _run_ok = (_run_last.get(_tc) == '通过')
            if _hit and _run_ok:
                _covered += 1
                continue
            if _hit and not _run_ok:
                _shell.append(_tc)
            if _missing_idx:
                _badpath.append(f'{_tc}→{_missing_idx}')
            if _tc in _nodel:
                if not (_nodel[_tc] or '').strip():
                    _noreason.append(_tc)
                elif _is_exempt_nodel(_nodel[_tc]):
                    _declared += 1
                else:
                    _noexempt.append(_tc)
                continue
            _missing.append(_tc)
        print(f'  终态 PASS {len(_pass_ids)} 条；spec 池 {_spec_dir}（{len(_spec_files)} 个文件）；实跑台账 {_rledger}；'
              f'已沉淀 {_covered}（spec∧台账末次=通过） ／ 壳/薄壳未沉淀 {len(_shell)} ／ 豁免不沉淀 {_declared} ／ 缺豁免 {len(_noexempt)} ／ 缺证 {len(_missing)}')
        if _shell:
            print(f'  壳/薄壳未沉淀（spec 存在但台账无末次通过）{len(_shell)}：' + '、'.join(_shell[:20]) + ('…' if len(_shell) > 20 else ''))
        if _badpath:
            dep_ok = False
            print(f'  ✗ 索引指向的 spec 不存在（{len(_badpath)}）：' + '、'.join(_badpath[:10]))
        if _missing:
            dep_ok = False
            print(f'  ✗ {len(_missing)} 条 PASS 既无有效沉淀（spec∧实跑台账末次=通过，含无 spec 或壳/薄壳）又未在 A3「不沉淀」表登记：'
                  + '、'.join(_missing[:20]) + ('…' if len(_missing) > 20 else ''))
        if _noreason:
            dep_ok = False
            print(f'  ✗ {len(_noreason)} 条在「不沉淀」表但未写原因：' + '、'.join(_noreason[:20]))
        if _noexempt:
            dep_ok = False
            print(f'  ✗ {len(_noexempt)} 条「不沉淀」登记缺有权方豁免（含壳/薄壳未实跑；模板句无效，须'
                  f'「豁免：<复核人>（有权方）＋日期（YYYY-MM-DD）＋原因（≥4字）」（复核人＝实际复核/拍板人，谁复核谁授权）；2026-12-24 整改单B）：'
                  + '、'.join(_noexempt[:20]) + ('…' if len(_noexempt) > 20 else ''))
        if dep_ok:
            print(f'  ✓ 全部终态 PASS 已沉淀或带有权方豁免（豁免不沉淀 {_declared} 条）')

# ===== 硬⑨：时间线机检（《计时与时间线规范》§十二.4 执行收尾挂点；2026-12-23 用户拍板）=====
# 每轮收尾调 timeline_check.py <时间线> --ledger <本轮账本> --upto run，退出码非 0 即红（禁收尾）。
# 时间线定位优先级：--timeline <path> → --timeline-id <册名>（{用例文件}/计时/<册名>_timeline.jsonl，自账本目录向上找 计时/）
# → 自动探测（仅当 计时/ 下恰有 1 个 *_timeline.jsonl 才采用，防误伤历史调用）。
# 生效时刻 2026-12-23 13:30；此前收尾的历史轮豁免不追溯（历史不补录）；生效后新轮未给出时间线文件=软提示不拦但必须显式带入。
print('\n=== 时间线机检（硬⑨ · 计时与时间线规范 §十二.4；2026-12-23 立）===')
tl_ok = True
RULE9_TS = '2026-12-23 05:30'   # 硬⑨生效时刻＝2026-12-23 13:30 北京时间（_norm_max 对 Z 结尾 UTC 行直接比字符串，故写 UTC 等值）
_tl_path = _timeline_arg
if not _tl_path and _timeline_id:
    _d9 = os.path.dirname(os.path.abspath(ledger))
    for _ in range(5):
        _cand = os.path.join(_d9, '计时', _timeline_id + '_timeline.jsonl')
        if os.path.exists(_cand):
            _tl_path = _cand; break
        _p9 = os.path.dirname(_d9)
        if _p9 == _d9: break
        _d9 = _p9
if not _tl_path:
    _d9 = os.path.dirname(os.path.abspath(ledger))
    for _ in range(5):
        _td9 = os.path.join(_d9, '计时')
        if os.path.isdir(_td9):
            _c9 = [os.path.join(_td9, f) for f in os.listdir(_td9) if f.endswith('_timeline.jsonl')]
            if len(_c9) == 1:
                _tl_path = _c9[0]
            break
        _p9 = os.path.dirname(_d9)
        if _p9 == _d9: break
        _d9 = _p9
if _norm_max < RULE9_TS:
    print(f'  ⚠ 生效前历史轮（账本最新落账 {_norm_max} < {RULE9_TS}；依据＝{_TS_SRC}）→ 豁免不追溯（历史不补录）')
elif not _tl_path or not os.path.exists(_tl_path):
    print('  ⚠ 未给出/未定位到时间线文件（--timeline <path> 或 --timeline-id <册名>）→ 硬⑨ 未执行，软提示不拦（生效后新轮须显式带入）')
else:
    _tc9 = ''
    _here9 = os.path.dirname(os.path.abspath(__file__))
    try:
        _cfg9 = None
        _env9 = os.environ.get('AGENT_COMPANY_JSON')
        if _env9 and os.path.isfile(_env9):
            _cfg9 = io.open(_env9, encoding='utf-8').read()
        if _cfg9 is None:
            for _cc in (os.path.join(_here9, 'agent-company.json'), os.path.join(os.path.dirname(_here9), 'agent-company.json')):
                if os.path.isfile(_cc):
                    _cfg9 = io.open(_cc, encoding='utf-8').read(); break
        if _cfg9:
            _ab9 = (json.loads(_cfg9).get('paths') or {}).get('Agent本体')
            if _ab9:
                _c9 = os.path.join(_ab9, 'tools', 'timeline_check.py')
                if os.path.exists(_c9): _tc9 = _c9
    except Exception:
        pass
    if not _tc9:
        _ar9 = _agent_root()
        for _c9 in ([os.path.join(_ar9, 'tools', 'timeline_check.py')] if _ar9 else []) + [
                    os.path.join(_here9, '..', '..', 'Agent本体', 'tools', 'timeline_check.py'),
                    os.path.join(_here9, '..', 'Agent本体', 'tools', 'timeline_check.py')]:
            if os.path.exists(_c9):
                _tc9 = os.path.abspath(_c9); break
    if not _tc9:
        print('  ⚠ 未找到 timeline_check.py → 硬⑨ 软跳过（人工跑 timeline_check --ledger --upto run 核对）')
    else:
        import subprocess as _sp9
        _pr9 = _sp9.run([sys.executable, '-X', 'utf8', _tc9, _tl_path, '--ledger', ledger, '--upto', 'run'], capture_output=True)
        _out9 = (_pr9.stdout or b'').decode('utf-8', 'replace') + (_pr9.stderr or b'').decode('utf-8', 'replace')
        if _pr9.returncode != 0:
            tl_ok = False
            print(f'  ✗ timeline_check 红（exit {_pr9.returncode}）：{os.path.basename(_tl_path)} ↔ {os.path.basename(ledger)}（--upto run）')
            for _ln9 in _out9.strip().split('\n')[-12:]:
                print('    ' + _ln9)
        else:
            print(f'  ✓ timeline_check 绿（exit 0）：{os.path.basename(_tl_path)} ↔ {os.path.basename(ledger)}（--upto run）')

# ===== 硬⑩：非 PASS 用户复核对账（《执行反馈闭环标准》§十六；2026-12-25 用户拍板）=====
# 全部非 PASS 终态（FAIL/SUSPEND/NOT_EXECUTED/BLOCKED/OBSERVE 等）逐 TC 须：
#   a) 在测试报告附A-1《本轮待复核清单》有固定 10 列行（§16.7）；
#   b) 清单复核状态与附B互证：`待复核`=不得已有有效拍板行；`已拍板/退回补证/已闭环`=须有有效拍板行
#      （附B行含 复核人/日期/结论齐全，结论为§16.5枚举且与终态匹配，复核记录写 `附B#<TC>`）。
#   c) v1.13 便利化扩校：`建议分流` 必填（§16.5枚举同词或 `待判`＋说明列写原因）；
#      `复核材料` 指针前缀必对（FAIL/SUSPEND＝`失败用例报告#`，其余＝`A2-复核卡#`）。
# 缺行/表头不符/终态或状态或记录不一致/结论非法 = 红（禁收尾）。生效时刻 2026-12-25 14:30，历史轮豁免不追溯。
print('\n=== 非 PASS 用户复核对账（硬⑩ · 闭环标准§十六；2026-12-25 立）===')
review_ok = True
RULE10_TS = '2026-12-25 06:30'   # 硬⑩生效时刻＝2026-12-25 14:30 北京时间（_norm_max 对 Z 结尾 UTC 行直接比字符串，故写 UTC 等值）
_REVIEW_CONCLUSIONS = ('建缺陷', '改用例口径', '需求变更转答疑', '退回补证', '转补测', '确认待复验', '确认环境阻塞', '确认观察项', '不测风险接受')
_REVIEW_ALLOWED = {
    'FAIL': ('建缺陷', '改用例口径', '需求变更转答疑', '退回补证', '不测风险接受'),
    'SUSPEND': ('确认待复验', '建缺陷', '改用例口径', '退回补证', '不测风险接受'),
    'NOT_EXECUTED': ('转补测', '改用例口径', '需求变更转答疑', '退回补证', '不测风险接受'),
    'BLOCKED': ('确认环境阻塞', '转补测', '改用例口径', '退回补证', '不测风险接受'),
    'OBSERVE': ('确认观察项', '改用例口径', '退回补证', '转补测', '不测风险接受'),
}
_nonpass = {str(k): x for k, x in seen.items() if _review_state(x) != 'PASS'}
if not _nonpass:
    print('  ✓ 无非 PASS 终态——用户复核不适用')
elif _norm_max < RULE10_TS:
    print(f'  ⚠ 生效前历史轮（账本最新落账 {_norm_max} < {RULE10_TS}；依据＝{_TS_SRC}）→ 豁免不追溯（历史不补录）')
else:
    def _appendix(letter):
        m = re.search(r'(?ms)^##\s*附' + letter + r'[^\n]*\n(.*?)(?=^##\s|\Z)', md)
        return m.group(1) if m else ''
    _sec_a, _sec_b = _appendix('A'), _appendix('B')
    if not _sec_a.strip():
        review_ok = False
        print('  ✗ 缺「## 附A」当前余项清单节——非 PASS 待复核项无处挂账（§16.2）')
    if not _sec_b.strip():
        review_ok = False
        print('  ✗ 缺「## 附B」呈报-拍板台账节——复核拍板无从对账（§16.4）')
    _b_rows = [ln for ln in _sec_b.splitlines() if ln.strip().startswith('|')]

    def _parse_review(vline, st):
        m = re.search(r'复核人\s*[：:]\s*([^|｜\n]+?)\s*[｜|]\s*日期\s*[：:]\s*(\d{4}-\d{2}-\d{2})\s*[｜|]\s*结论\s*[：:]\s*([^\s|｜；;，,。（(]+)', vline)
        if not m:
            return None, '缺复核人/日期/结论固定格式'
        _nm, _cc = m.group(1).strip(), m.group(3).strip()
        if (not _nm) or _nm in ('待定', 'TBD', 'tbd', '-', '—', '待补充', 'xxx', 'XXX', '某某', '复核人'):
            return None, f'复核人无效：{_nm}'
        if _cc not in _REVIEW_CONCLUSIONS:
            return None, f'结论不在枚举内：{_cc}'
        if _cc not in _REVIEW_ALLOWED.get(st, _REVIEW_CONCLUSIONS):
            return None, f'结论{_cc}不适用于终态{st}'
        return _cc, ''

    # ===== 附A-1 本轮待复核清单（固定10列，§16.7）=====
    _LIST_EXPECT = ['序号', 'TC编号', '标题', 'P级', '终态', '复核状态', '复核材料', '建议分流', '复核记录', '说明']
    _list_rows = {}
    _ml = re.search(r'(?ms)^###\s*附A-1[^\n]*\n(.*?)(?=^###\s|^##\s|\Z)', md)
    if not _ml:
        review_ok = False
        print('  ✗ 缺「### 附A-1、本轮待复核清单」固定清单（§16.7；每轮必更）')
    else:
        _lines = [ln for ln in _ml.group(1).splitlines() if ln.strip().startswith('|')]
        _hdr = None
        for _li, ln in enumerate(_lines):
            _cells = [c.strip() for c in ln.strip().strip('|').split('|')]
            if 'TC编号' in [c.replace(' ', '') for c in _cells]:
                _hdr = (_li, _cells)
                break
        if not _hdr:
            review_ok = False
            print('  ✗ 附A-1 待复核清单缺表头（固定10列：序号|TC 编号|标题|P 级|终态|复核状态|复核材料|建议分流|复核记录|说明）')
        else:
            _hi, _hc = _hdr
            if [c.replace(' ', '') for c in _hc] != _LIST_EXPECT:
                review_ok = False
                print('  ✗ 附A-1 表头不符固定10列：' + '|'.join(_hc))
            for ln in _lines[_hi + 1:]:
                _cells = [c.strip() for c in ln.strip().strip('|').split('|')]
                if len(_cells) < len(_LIST_EXPECT):
                    continue
                _tc = _cells[1]
                if re.match(r'^TC-[A-Za-z0-9][A-Za-z0-9_-]*$', _tc):
                    _list_rows[_tc] = _cells

    _pending, _reviewed, _reds = [], [], []
    for tid, x in sorted(_nonpass.items()):
        st = _review_state(x)
        rows = [ln for ln in _b_rows if re.search(r'(?<![A-Za-z0-9_-])' + re.escape(tid) + r'(?![A-Za-z0-9_-])', ln)]
        valid = None
        row_errs = []
        for ln in rows:
            cc, err = _parse_review(ln, st)
            if cc:
                valid = cc
                break
            if re.search(r'待拍板|待呈报|待复核|待用户|待确认|待复验', ln):
                continue
            row_errs.append(err)
        lc = _list_rows.get(tid)
        if lc is None:
            _reds.append(f'{tid}({st})：附A-1 待复核清单缺行（§16.7）')
            continue
        _suggest = lc[7].strip()
        if _suggest not in _REVIEW_CONCLUSIONS and _suggest != '待判':
            _reds.append(f'{tid}({st})：附A-1 建议分流非法（{_suggest!r}；须为 §16.5 枚举同词或 待判）')
        elif _suggest == '待判' and lc[9].strip() in ('', '—'):
            _reds.append(f'{tid}({st})：附A-1 建议分流=待判 但说明列未写待定原因（§16.7）')
        _mat = lc[6].strip()
        if st in ('FAIL', 'SUSPEND'):
            if '失败用例报告#' not in _mat:
                _reds.append(f'{tid}({st})：附A-1 复核材料须指向 失败用例报告#<TC>，实为 {_mat!r}')
        else:
            if 'A2-复核卡#' not in _mat:
                _reds.append(f'{tid}({st})：附A-1 复核材料须指向 测试报告 A2-复核卡#<TC>，实为 {_mat!r}')
            _lack10 = _fullcase_missing(md, r'(?m)^#{2,6}\s[^\n]*A2-复核卡#' + re.escape(tid) + r'(?![A-Za-z0-9_-])', '复核状态')
            if _lack10:
                _reds.append(f'{tid}({st})：A2-复核卡#<TC> 的「用例全量数据」块不达标（{_lack10}；闭环§16.8·v1.14）')
        if lc[4].strip().upper() != st:
            _reds.append(f'{tid}({st})：清单终态写{lc[4].strip()!r}与账本{st}不符')
            continue
        lstatus = lc[5].strip()
        lrec = lc[8].strip()
        if lstatus not in ('待复核', '已拍板', '退回补证', '已闭环'):
            _reds.append(f'{tid}({st})：清单复核状态非法({lstatus!r})，须为 待复核/已拍板/退回补证/已闭环')
            continue
        if lstatus == '待复核':
            if valid:
                _reds.append(f'{tid}({st})：附B已有有效拍板行但清单仍写待复核（未同步）')
            elif row_errs:
                _reds.append(f'{tid}({st})：附B行{row_errs[0]}')
            else:
                _pending.append(tid)
        else:
            if not valid:
                if row_errs:
                    _reds.append(f'{tid}({st})：附B行{row_errs[0]}')
                else:
                    _reds.append(f'{tid}({st})：清单写{lstatus}但附B无有效拍板行（复核人/日期/结论）')
                continue
            if lstatus == '退回补证' and valid != '退回补证':
                _reds.append(f'{tid}({st})：清单写退回补证但附B结论为{valid}')
                continue
            if valid == '退回补证' and lstatus != '退回补证':
                _reds.append(f'{tid}({st})：附B结论为退回补证但清单状态为{lstatus}')
                continue
            if not re.search(r'附B#\s*' + re.escape(tid) + r'(?![A-Za-z0-9_-])', lrec):
                _reds.append(f'{tid}({st})：清单复核记录须写附B#{tid}，实为{lrec!r}')
                continue
            _reviewed.append(tid)
    if _reds:
        review_ok = False
        print(f'  ✗ 非 PASS 复核对账红 {len(_reds)}/{len(_nonpass)} 条（附A-1待复核 {len(_pending)} 条／附B已拍板 {len(_reviewed)} 条）')
        for _rr in _reds[:10]:
            print('    - ' + _rr)
        if len(_reds) > 10:
            print(f'    …另 {len(_reds) - 10} 条')
    else:
        print(f'  ✓ 非 PASS {len(_nonpass)} 条全部可对账：附A-1待复核 {len(_pending)} 条／附B已拍板 {len(_reviewed)} 条／建议分流与复核材料指针 ✓／A2-复核卡用例全量数据置顶＋五字段齐全 ✓（§十六·v1.15）')

# ===== 硬⑦v4：质疑门计时留痕校验（机检加固·2026-12-27 生效）=====
# 生效后收尾、非「质疑门降级」的轮次：时间线须有合法 exreview begin/end（actor=usecase-execution-challenger、
# 时长>0、artifact 非空，且 end 时刻不早于账本最新落账——旧轮 exreview 段不可复用）。
print('\n=== 质疑门计时留痕校验（硬⑦v4 · 生效 2026-12-27）===')
gate_tl_ok = True


def _bj16(s):
    s = str(s or '').strip()
    if not s:
        return ''
    m = re.match(r'^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})', s)
    if not m:
        return ''
    base = m.group(1) + ' ' + m.group(2)
    if s.endswith('Z'):
        try:
            _d = datetime.datetime.strptime(base, '%Y-%m-%d %H:%M') + datetime.timedelta(hours=8)
            return _d.strftime('%Y-%m-%d %H:%M')
        except Exception:
            return base
    return base


def _tl_read_rows(path):
    rows = []
    try:
        for _ln in io.open(path, encoding='utf-8'):
            _ln = _ln.strip()
            if not _ln:
                continue
            try:
                rows.append(json.loads(_ln))
            except Exception:
                pass
    except Exception:
        pass
    return rows


def _tl_phase_pairs(rows, phase):
    """返回 (phase) 的合法 end 行列表：成对 start/end、actor 命中、时长>0、artifact 非空。"""
    open_map = {}
    good = []
    actor_need = {'exreview': 'usecase-execution-challenger', 'qc': 'usecase-qc'}.get(phase, '')
    for r in rows:
        if str(r.get('phase') or '') != phase:
            continue
        ev = str(r.get('event') or '')
        rd = str(r.get('round') or '')
        if ev.endswith('_start'):
            open_map.setdefault(rd, []).append(r)
        elif ev.endswith('_end'):
            if open_map.get(rd):
                open_map[rd].pop()
                dur = r.get('net_ms') or r.get('elapsed_ms') or r.get('active_ms') or 0
                act = str(r.get('actor') or '')
                art = str(r.get('artifact') or '').strip()
                if dur and dur > 0 and actor_need in act and art:
                    good.append(r)
    return good


_ledger_bj16 = _bj16(max_ts or '')
if _norm_max < HARDEN_TS:
    print(f'  ⚠ 生效前历史轮（账本最新落账 {_norm_max} < {HARDEN_TS}；依据＝{_TS_SRC}）→ 豁免不追溯')
elif re.search(r'质疑门降级', md) and not re.search(r'(?m)^#{2,3} [^\n]*双账本', md):
    print('  ✓ 本轮为「质疑门降级」轮（同块附抽验）→ exreview 计时留痕不适用')
elif not _tl_path or not os.path.exists(_tl_path):
    gate_tl_ok = False
    print('  ✗ 生效后新轮须带 --timeline / --timeline-id 以核 exreview 计时留痕（缺失=禁收尾）')
else:
    _tl_rows = _tl_read_rows(_tl_path)
    _valid_ex = _tl_phase_pairs(_tl_rows, 'exreview')
    _late_ex = [r for r in _valid_ex if _bj16(r.get('ts')) and _ledger_bj16 and _bj16(r.get('ts')) >= _ledger_bj16]
    if _late_ex:
        print(f'  ✓ exreview 计时留痕在案：{len(_valid_ex)} 段合法（其中 {len(_late_ex)} 段不早于账本最新落账 {_ledger_bj16}）')
    elif _valid_ex:
        gate_tl_ok = False
        print(f'  ✗ exreview 合法段 {len(_valid_ex)} 条但均早于账本最新落账 {_ledger_bj16}——本轮判定缺 exreview 计时（旧轮段不可复用）')
    else:
        gate_tl_ok = False
        print('  ✗ 时间线缺合法 exreview begin/end（actor=usecase-execution-challenger、时长>0、artifact 非空）——判定质疑门无计时留痕')

# ===== 硬⑪：独立质检放行指针（机检加固·2026-12-27 生效）=====
# 报告宣称放行/质检绿/复检放行时：附C 须有固定机检行 `**独立质检结论**：放行｜报告：`xxx_质检报告_vN.md`｜红 0／黄 N／绿 N｜日期 YYYY-MM-DD`，
# 指向的质检报告存在且含阳性放行表述，时间线有合法 qc 段（actor=usecase-qc）。未宣称放行不适用（执行收尾阶段不受影响）。
print('\n=== 独立质检放行指针校验（硬⑪ · 生效 2026-12-27）===')
qc_ptr_ok = True


def _qc_release_claim(text):
    pats = [r'交付放行', r'复检放行', r'独立质检结论\s*[：:]\s*放行', r'质检结论\s*[：:]\s*放行',
            r'放行判定\s*[：:=]\s*放行', r'已放行', r'允许交付', r'质检绿(?!\s*[=＝])']
    for p in pats:
        for mm in re.finditer(p, text):
            pre = text[max(0, mm.start() - 16):mm.start()]
            if re.search(r'(?:不|未|无|禁|非|待|尚|宣称|不可|免)[^。；\n]{0,12}$', pre):
                continue
            if re.search(r'[=＝＋+]\s*$', pre):
                continue
            return True
    return False


if _norm_max < HARDEN_TS:
    print(f'  ⚠ 生效前历史轮（账本最新落账 {_norm_max} < {HARDEN_TS}；依据＝{_TS_SRC}）→ 豁免不追溯')
elif not _qc_release_claim(md):
    print('  ✓ 本轮未宣称「放行/质检绿」→ 放行指针校验不适用（宣称放行即须挂附C机检行）')
else:
    _mc = re.search(r'(?ms)^#{1,3}\s*附C[^\n]*\n(.*?)(?=^#{1,3}\s|\Z)', md)
    if not _mc:
        qc_ptr_ok = False
        print('  ✗ 报告宣称放行但缺「附C、独立质检记录」节——放行指针无处落')
    else:
        _sec_c = _mc.group(1)
        _lines = re.findall(r'[^\n]*独立质检结论[^\n]*', _sec_c)
        if not _lines:
            qc_ptr_ok = False
            print('  ✗ 附C 缺机检可读「独立质检结论」行（固定格式：**独立质检结论**：放行｜报告：`xxx_质检报告_vN.md`｜红 0／黄 N／绿 N｜日期 YYYY-MM-DD）')
        else:
            _line = _lines[-1]
            _verdict_ok = ('不放行' not in _line) and bool(re.search(r'放行', _line))
            _red_m = re.search(r'红\s*[：:]?\s*(\d+)', _line)
            _red_ok = bool(_red_m and int(_red_m.group(1)) == 0)
            _file_m = re.search(r'报告\s*[：:]\s*`?([^`｜|\s]+?\.md)`?', _line)
            _fpath = ''
            if _file_m:
                _fn = _file_m.group(1)
                if os.path.isabs(_fn):
                    if os.path.exists(_fn):
                        _fpath = _fn
                else:
                    _base = os.path.dirname(os.path.abspath(report))
                    for _i in range(4):
                        _cand = os.path.join(_base, _fn)
                        if os.path.exists(_cand):
                            _fpath = _cand
                            break
                        _nb = os.path.dirname(_base)
                        if _nb == _base:
                            break
                        _base = _nb
            _qc_content = ''
            if _fpath:
                try:
                    _qc_content = io.open(_fpath, encoding='utf-8', errors='ignore').read()
                except Exception:
                    _qc_content = ''
            _qc_file_ok = bool(_fpath) and _qc_release_claim(_qc_content)
            _qc_tl_ok = bool(_tl_path and os.path.exists(_tl_path)
                             and _tl_phase_pairs(_tl_read_rows(_tl_path), 'qc'))
            if _verdict_ok and _red_ok and _qc_file_ok and _qc_tl_ok:
                print(f'  ✓ 附C 放行指针有效：质检报告 {os.path.basename(_fpath)} 在案含阳性放行；红 0；时间线 qc 段合法')
            else:
                qc_ptr_ok = False
                if not _verdict_ok:
                    print(f'  ✗ 附C 最后一条独立质检结论非「放行」：{_line[:120]}')
                if not _red_ok:
                    print('  ✗ 附C 独立质检结论缺「红 0」或红项>0（须写 红 0／黄 N／绿 N）')
                if not _fpath:
                    print('  ✗ 附C 独立质检结论引用的质检报告文件不存在（按报告目录及上溯 3 级查找）')
                elif not _qc_file_ok:
                    print(f'  ✗ 质检报告 {os.path.basename(_fpath)} 内未检出阳性放行表述（复检放行/交付放行/质检结论：放行）')
                if not _qc_tl_ok:
                    print('  ✗ 宣称放行但时间线缺合法 qc begin/end（actor=usecase-qc、时长>0、artifact 非空）')

print(f'''
=== 判定 ===
数字 {"✓ 一致" if ok_all else "✗ 不一致，禁收尾"} ／ 结构 {"✓ 合规" if struct_ok else "✗ 缺节/缺字段，禁收尾"} ／ 收尾状态 {"✓ 已同步" if close_ok else "✗ 报告落后，禁开新轮"} ／ 回写台账 {"✓ 清零" if not wb_pending_n else "✗ 残留，禁收尾"} ／ 批次行 {"✓ 配对齐" if batch_ok else "✗ 漏配对/漏记，禁收尾"} ／ 失败报告 {"✓ 对上/不适用" if fr_ok else "✗ 缺失/缺卡片，禁收尾"} ／ 质疑门 {"✓ 在案/豁免" if gate_ok else "✗ 缺结论节，禁收尾"} ／ 沉淀 {"✓ 齐/豁免" if dep_ok else "✗ PASS 未沉淀，禁收尾"} ／ 时间线 {"✓ 通过/豁免" if tl_ok else "✗ 未过/缺段，禁收尾"} ／ 非PASS复核 {"✓ 对账/豁免" if review_ok else "✗ 缺挂账/缺复核人，禁收尾"} ／ 质疑门计时 {"✓ 在案/不适用" if gate_tl_ok else "✗ 缺 exreview 留痕，禁收尾"} ／ 质检放行指针 {"✓ 在案/不适用" if qc_ptr_ok else "✗ 放行指针缺失/无效，禁收尾"}

=== 收尾三件事检查（usecase-executor §6.9；开工第 0 步=先跑本脚本验上轮）===
1. 账本落定 ✓（{N} 条）
2. 报告三段式更新 → 1.1~1.4 总进度（每轮必更）＋新增轮次块 12 字段（只增）＋头部「最后收尾」声明行＋附A-1《本轮待复核清单》（固定10列逐TC，§16.7；建议分流必填＝枚举或待判＋说明原因、复核材料指针必对）＋附A 余项清单（每轮必更）＋失败用例专项报告（有 FAIL/SUSPEND 时，§20.10；硬⑥）＋非 PASS 复核清单与附B互证（硬⑩）＋复核卡「用例全量数据」块（硬⑥/硬⑩·v1.14）＋质疑门/双账本结论节（生效后新轮，硬⑦）＋A3 沉淀清单（不沉淀的逐条写明原因并带有权方豁免，硬⑧）→ 更新后重跑本脚本须全绿
3. memory 更新（关键拍板/新教训）
''')
if not (ok_all and struct_ok and close_ok and batch_ok and fr_ok and gate_ok and dep_ok and tl_ok and review_ok and gate_tl_ok and qc_ptr_ok): sys.exit(1)
if wb_pending_n: sys.exit(1)
