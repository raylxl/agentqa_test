# -*- coding: utf-8 -*-
"""gate_scan.py — 质疑门开工巡检闸（2026-11-20 立 · 质疑门补账整改③；2026-12-21 改按册/按线判定）
原则：任何会话开工（executor 开批/orchestrator 调度/手写轮动账本前）先跑本脚本——
只按本线/本册判定：本线现行册生效时刻（2026-11-18）后收尾的轮次缺质疑门覆盖即红；
跨线历史欠账只作告警、不再连坐本线（2026-12-21 用户拍板「按册判定，跨线告警」）。
只认机器事实（报告轮次块/覆盖声明/降级声明），零依赖自觉。
用法：
  python gate_scan.py --line <需求名/关键词>      # 推荐：只判本线现行报告，跨线缺账仅告警
  python gate_scan.py --book <报告名/路径子串>    # 指定单册（可多次），该册缺门才红
  python gate_scan.py --all（或无参数）            # 全局判定（审计用；任一漏门即红）
  python gate_scan.py --verbose                   # 附加跨线明细
退出码：0=判定范围内无漏门可开工；1=有漏门 / 报告根不可达 / 指定范围未匹配到报告
"""
import io, os, re, sys, json, argparse, subprocess

def _load_company_cfg():
    here = os.path.dirname(os.path.abspath(__file__))
    cands = []
    env = os.environ.get('AGENT_COMPANY_CONFIG')
    if env:
        cands.append(env)
    cands += [
        os.path.join(here, '..', 'agent-company.json'),
        os.path.join(here, '..', '..', '..', 'agentqa_test', '公司包', 'agent-company.json'),
        os.path.join(here, '..', 'agentqa_test', '公司包', 'agent-company.json'),
    ]
    for p in cands:
        if p and os.path.isfile(p):
            try:
                cfg = json.load(io.open(p, encoding='utf-8'))
                local = os.path.join(os.path.dirname(p), 'agent-company.local.json')
                if os.path.isfile(local):
                    lc = json.load(io.open(local, encoding='utf-8'))
                    for k, v in lc.items():
                        if isinstance(v, dict) and isinstance(cfg.get(k), dict):
                            cfg.setdefault(k, {}).update(v)
                        else:
                            cfg[k] = v
                return cfg
            except Exception:
                pass
    return {}

def _resolve_base():
    here = os.path.dirname(os.path.abspath(__file__))
    cfg = _load_company_cfg()
    cfg_base = cfg.get('paths', {}).get('用例文件')
    if cfg_base and os.path.isdir(cfg_base):
        return os.path.normpath(cfg_base)
    # 跨机/包布局反推（不写回配置，避免正本路径污染）
    cands = [
        os.path.join(here, '..', '需求用例库', '用例文件'),              # jt_chrome 同级
        os.path.join(here, '..', '..', '..', '需求用例库', '用例文件'),    # agentqa_test/公司包/jt_exec
        os.path.join(here, '..', '..', '需求用例库', '用例文件'),
        os.path.join(here, '..', '..', '..', '..', '需求用例库', '用例文件'),
    ]
    for c in cands:
        if os.path.isdir(c):
            return os.path.normpath(c)
    return os.path.normpath(cfg_base) if cfg_base else ''

BASE = _resolve_base()
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if not BASE or not os.path.isdir(BASE):
    print(f'[红] 报告根不可达：{BASE or "(未解析)"}（配置 paths.用例文件 / 包布局反推均失败，禁扫 0 份假绿）')
    sys.exit(1)
RULE_TS = '2026-11-18'
SKIP_DIRS = {'历史版本', '__pycache__', '_snap', 'locks', '.git'}
SKIP_DIR_PREFIX = ('_勘误备份',)

def discover(base):
    found = []
    for root, dirs, files in os.walk(base):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith(SKIP_DIR_PREFIX)]
        for f in files:
            if not f.endswith('.md') or '测试报告' not in f or f.endswith('_data.md'):
                continue
            found.append(os.path.join(root, f))
    return sorted(found)

def evaluate(path):
    """返回 (has_gate, uncovered, bad_dg, nodate)"""
    md = io.open(path, encoding='utf-8', errors='ignore').read()
    has_gate = bool(re.search(r'双账本|质疑门', md))
    blocks = re.split(r'(?m)^###\s+', md)
    cov = ' '.join(re.findall(r'质疑门覆盖[：:][^\n]{0,120}', md))
    cov_nums = set(int(x) for x in re.findall(r'第\s*(\d+)\s*轮', cov))
    for a, b in re.findall(r'(\d+)\s*[~～]\s*(\d+)', cov):
        cov_nums.update(range(int(a), int(b) + 1))
    uncovered, bad_dg, nodate = [], [], []
    for blk in blocks:
        hm = re.match(r'第\s*(\d+)\s*轮[^\n]*?（[^）]*?(\d{4}-\d{2}-\d{2})', blk)
        if not hm:
            hm2 = re.match(r'第\s*(\d+)\s*轮', blk)
            if hm2:
                nodate.append(f'第{hm2.group(1)}轮')
            continue
        rn, rd = int(hm.group(1)), hm.group(2)
        if rd < RULE_TS or rn in cov_nums:
            continue
        if re.search(r'双账本|质疑门', blk):
            if '质疑门降级' in blk and '抽验' not in blk:
                bad_dg.append(f'第{rn}轮(降级无抽验)')
            continue
        if '质疑门降级' in blk and '抽验' in blk:
            continue
        uncovered.append(f'第{rn}轮({rd})')
    return has_gate, uncovered, bad_dg, nodate

def group_key(path):
    b = os.path.basename(path)
    return b.split('_测试报告')[0]

def main():
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument('--line', action='append', default=[], help='按线判定：报告路径/文件名含此关键词')
    ap.add_argument('--book', action='append', default=[], help='按册判定：报告路径/文件名含此子串')
    ap.add_argument('--all', action='store_true', help='全局判定（审计用）')
    ap.add_argument('--verbose', action='store_true')
    args = ap.parse_args()

    all_files = discover(BASE)
    target_map = {}   # path -> 说明
    skipped_note = []

    if args.book:
        mode = '按册（--book）'
        for p in all_files:
            rel = os.path.relpath(p, BASE)
            if any(k in rel or k in os.path.basename(p) for k in args.book):
                target_map[p] = '指定册'
        if not target_map:
            print(f'[红] --book 未匹配到任何报告：{args.book}（发现 {len(all_files)} 份）')
            sys.exit(1)
    elif args.line:
        mode = '按线（--line）'
        matched = {}
        for p in all_files:
            rel = os.path.relpath(p, BASE)
            if any(k in rel for k in args.line):
                matched.setdefault(group_key(p), []).append(p)
        if not matched:
            print(f'[红] --line 未匹配到任何报告：{args.line}（发现 {len(all_files)} 份；关键词须出现在报告文件名/路径中）')
            sys.exit(1)
        for g, ps in matched.items():
            ps_sorted = sorted(ps, key=lambda x: (os.path.getmtime(x), len(os.path.basename(x))), reverse=True)
            target_map[ps_sorted[0]] = f'本线现行（组 {g}）'
            for old in ps_sorted[1:]:
                skipped_note.append((old, ps_sorted[0]))
    else:
        mode = '全局（--all/无参数）'
        for p in all_files:
            target_map[p] = '全局'

    print(f'[i] 扫描目录：{BASE}（发现 {len(all_files)} 份报告；模式：{mode}，判定 {len(target_map)} 份）')
    if args.line:
        print(f'[i] 本线关键词：{args.line}')

    bad_targets = 0
    bad_cross = 0
    cross_lines = []
    for p in sorted(target_map, key=lambda x: os.path.relpath(x, BASE)):
        has_gate, uncovered, bad_dg, nodate = evaluate(p)
        rel = os.path.relpath(p, BASE)
        prob = (not has_gate) or uncovered or bad_dg
        if nodate:
            print(f'  ⚠ 无日期轮次（人工核对生效期）：{"、".join(nodate[:8])}（{rel}）')
        print(f'{"✗" if prob else "✓"} {rel}' + ('：' if prob else ''))
        if not has_gate:
            print('    报告无质疑门/双账本结论节'); bad_targets += 1
        if uncovered:
            print('    漏门轮次：' + '、'.join(uncovered) + '——先补账（质疑门覆盖声明/逐轮双账本）再开工'); bad_targets += len(uncovered)
        if bad_dg:
            print('    降级不合规：' + '、'.join(bad_dg) + '——降级须同块附抽验记录'); bad_targets += len(bad_dg)

    # 跨线（/非目标）报告：只告警，不参与退出码
    for p in all_files:
        if p in target_map:
            continue
        has_gate, uncovered, bad_dg, nodate = evaluate(p)
        if (not has_gate) or uncovered or bad_dg:
            bad_cross += 1
            cross_lines.append(os.path.relpath(p, BASE))

    if skipped_note:
        print(f'[i] 本线同组旧版报告 {len(skipped_note)} 份未判（以最新版为准）：')
        for old, new in skipped_note[:10]:
            print(f'    - {os.path.relpath(old, BASE)}（现行：{os.path.basename(new)}）')

    if bad_cross and not mode.startswith('全局'):
        print(f'\n⚠ 跨线告警（非本次判定范围，不阻本线开工）：{bad_cross} 份报告存在漏门/不合规')
        if args.verbose:
            for x in cross_lines:
                print(f'    - {x}')
        else:
            print('    （明细加 --verbose；本线开工时仍按本线判定，跨线欠账由各自线补账）')

    print('\n=== 在途锁状态（book_lock · 并发互踩防护）===')
    lock_py = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'book_lock.py')
    if os.path.isfile(lock_py):
        try:
            subprocess.run([sys.executable, lock_py, 'status'])
        except Exception as e:
            print('  ⚠ 锁状态读取失败：', e)
    else:
        print('  （本目录无 book_lock.py，跳过锁查询）')

    print('\n=== 巡检判定 ===')
    if bad_targets:
        print(f'✗ 判定范围（{mode}）内 {bad_targets} 处漏门/不合规——禁开新轮，先补账（executor §0.8 开工第 0 步）')
        sys.exit(1)
    scope_txt = '全局' if mode.startswith('全局') else '本线/本册'
    print(f'✓ {scope_txt}生效后轮次质疑门覆盖在案——可开工（跨线欠账 {bad_cross} 份仅告警，不阻本线）')

if __name__ == '__main__':
    main()
