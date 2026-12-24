# -*- coding: utf-8 -*-
"""version_module_check.py — 优化需求版本模块归属校验（2026-12-19 立；同日 v1.1 支持同模块混排+来源标记）

用途：校验「优化需求版本模块」的版本归属清单（_版本归属.json）与分章源/成册是否一致。
规则（清单 schema 1.1）：
  1. 清单内 TC 唯一、无跨模块重复；各模块/节 tc_ids 与 tc_count 一致；total=new+revised。
  2. 清单内每条 TC 在成册中恰好出现一次、落在声明模块章与声明小节（有 sections 时）。
  3. 来源标记：source=optimization_new 的节/模块内 TC 标题须含 markers.new_title_marker；
     source=baseline_regression 的须含 markers.revised_title_marker；source=mixed 的二者其一且不得双标。
     成册带 new_title_marker 的 TC 数=counts.new、带 revised_title_marker 的=counts.revised；
     清单外 TC 不得带任一来源标记；基线未变=成册总 TC − 清单总数=counts.baseline_unchanged。
  4. 模块章名含 markers.new_chapter_contains（防回潮并入原需求章）；成册/分章源须含迁移指针（存在原需求回归条时）。
  5. 分章源与成册 TC 集合一致（每个 TC 恰好一次）。

用法：
  python version_module_check.py --book <成册.md> --chapter-dir <分章目录> --manifest <_版本归属.json> [--json]
  python version_module_check.py --selftest
退出码：0=通过；1=有违规；2=输入/解析错误。
"""
import argparse
import io
import json
import os
import re
import shutil
import sys
import tempfile

TC_HEAD = re.compile(r'^####\s+(TC-[A-Z0-9][A-Z0-9-]*)\s+(.*)$')
CH_HEAD = re.compile(r'^##\s+(.+)$')
SEC_HEAD = re.compile(r'^###\s+(\d{1,2}\.\d+)\s+(.*)$')
CNT_RE = re.compile(r'（\d+\s*条）')
MARKERS = ('optimization_new', 'baseline_regression', 'mixed')


def _read(path):
    with io.open(path, encoding='utf-8-sig') as f:
        return f.read()


def _norm_ch(name):
    return CNT_RE.sub('', name).strip()


def parse_book(text):
    chapters = []
    cur_ch = None
    cur_sec = None
    tcs = {}
    dup = []
    order = []
    for line in text.splitlines():
        m = CH_HEAD.match(line)
        if m:
            cur_ch = {'name': _norm_ch(m.group(1)), 'sections': {}, 'tcs': []}
            chapters.append(cur_ch)
            cur_sec = None
            continue
        m = SEC_HEAD.match(line)
        if m and cur_ch is not None:
            cur_sec = m.group(1)
            cur_ch['sections'].setdefault(cur_sec, [])
            continue
        m = TC_HEAD.match(line)
        if m:
            tid = m.group(1)
            if tid in tcs:
                dup.append(tid)
                continue
            tcs[tid] = {'chapter': cur_ch['name'] if cur_ch else '', 'section': cur_sec, 'title_line': line}
            order.append(tid)
            if cur_ch is not None:
                cur_ch['tcs'].append(tid)
                if cur_sec is not None:
                    cur_ch['sections'].setdefault(cur_sec, []).append(tid)
    return chapters, tcs, order, dup


def parse_chapter_dir(path):
    tcs = {}
    dup = []
    text_all = []
    for fn in sorted(os.listdir(path)):
        if not fn.endswith('.md') or fn.startswith('_'):
            continue
        text = _read(os.path.join(path, fn))
        text_all.append(text)
        for line in text.splitlines():
            m = TC_HEAD.match(line)
            if m:
                tid = m.group(1)
                if tid in tcs:
                    dup.append(tid)
                else:
                    tcs[tid] = fn
    return tcs, dup, '\n'.join(text_all)


def _edges(manifest):
    """展开为条目清单：返回 (items, err)"""
    items = []
    for mod in manifest.get('modules') or []:
        chapter = _norm_ch(mod.get('chapter', ''))
        secs = mod.get('sections')
        if secs:
            mod_ids = []
            for sec in secs:
                src = sec.get('source') or mod.get('source') or 'mixed'
                sid = str(sec.get('section_id')) if sec.get('section_id') is not None else None
                for tid in sec.get('tc_ids') or []:
                    items.append((tid, chapter, sid, src))
                    mod_ids.append(tid)
            if mod.get('tc_ids') is not None and set(mod['tc_ids']) != set(mod_ids):
                return items, '模块 %s tc_ids 与 sections 并集不一致' % (mod.get('module_id') or mod.get('name'))
        else:
            src = mod.get('source') or 'mixed'
            for tid in mod.get('tc_ids') or []:
                items.append((tid, chapter, None, src))
    return items, None


def validate(manifest, book_text, chapter_dir):
    errors = []
    notes = []

    def err(msg):
        errors.append(msg)

    for k in ('version', 'counts', 'modules', 'markers'):
        if k not in manifest:
            return ['清单缺字段: %s' % k], notes
    counts = manifest['counts'] or {}
    markers = manifest['markers'] or {}
    new_m = markers.get('new_title_marker', '')
    rev_m = markers.get('revised_title_marker', '')
    new_ch_kw = markers.get('new_chapter_contains', '')
    modules = manifest.get('modules') or []
    if not modules:
        return ['清单 modules 为空'], notes
    if not new_m or not rev_m:
        return ['清单 markers 缺 new_title_marker / revised_title_marker'], notes

    # 结构 & 计数
    all_ids = []
    for mod in modules:
        mid = mod.get('module_id') or mod.get('name')
        if not _norm_ch(mod.get('chapter', '')):
            err('模块 %s 缺 chapter' % mid)
        ids = mod.get('tc_ids')
        if not isinstance(ids, list) or not all(isinstance(x, str) and x for x in ids):
            err('模块 %s tc_ids 非法' % mid)
            continue
        if mod.get('tc_count') is not None and mod.get('tc_count') != len(ids):
            err('模块 %s tc_count=%s 与明细 %d 不一致' % (mid, mod.get('tc_count'), len(ids)))
        if len(ids) != len(set(ids)):
            err('模块 %s 内 TC 重复' % mid)
        all_ids.extend(ids)
        for sec in mod.get('sections') or []:
            src = sec.get('source') or mod.get('source')
            if src not in MARKERS:
                err('模块 %s 节 %s source=%s 非法（应 %s）' % (mid, sec.get('section_id'), src, '/'.join(MARKERS)))
    if len(all_ids) != len(set(all_ids)):
        err('清单内 TC 跨模块重复: %s' % sorted({x for x in all_ids if all_ids.count(x) > 1})[:10])
    if counts.get('total') is not None and int(counts['total']) != len(all_ids):
        err('清单 counts.total=%s 与实际 %d 不一致' % (counts['total'], len(all_ids)))
    edges, edge_err = _edges(manifest)
    if edge_err:
        err(edge_err)

    # 成册解析
    chapters, book_tcs, order, book_dup = parse_book(book_text)
    if book_dup:
        err('成册存在重复 TC: %s' % sorted(set(book_dup))[:10])
    ch_names = {c['name'] for c in chapters}
    book_new = [t for t in order if new_m in book_tcs[t]['title_line']]
    book_rev = [t for t in order if rev_m in book_tcs[t]['title_line']]
    both = [t for t in order if new_m in book_tcs[t]['title_line'] and rev_m in book_tcs[t]['title_line']]
    if both:
        err('同一 TC 同时带两种来源标记: %s' % both[:10])
    if counts.get('new') is not None and int(counts['new']) != len(book_new):
        err('成册新优化标记 TC 数=%d，清单 counts.new=%s 不一致' % (len(book_new), counts['new']))
    if counts.get('revised') is not None and int(counts['revised']) != len(book_rev):
        err('成册原需求回归标记 TC 数=%d，清单 counts.revised=%s 不一致' % (len(book_rev), counts['revised']))
    if counts.get('total') is not None and int(counts['total']) != len(book_new) + len(book_rev):
        err('清单 counts.total=%s ≠ 成册新标记 %d + 回归标记 %d' % (counts['total'], len(book_new), len(book_rev)))
    if counts.get('baseline_unchanged') is not None:
        exp = len(order) - len(all_ids)
        if int(counts['baseline_unchanged']) != exp:
            err('基线未变条数=成册 %d − 清单 %d = %d，与清单 baseline_unchanged=%s 不一致'
                % (len(order), len(all_ids), exp, counts['baseline_unchanged']))
    manifest_set = set(all_ids)
    stray = [t for t in order if t not in manifest_set and (new_m in book_tcs[t]['title_line'] or rev_m in book_tcs[t]['title_line'])]
    if stray:
        err('清单外 TC 带来源标记: %s' % stray[:10])
    for tid in all_ids:
        if tid not in book_tcs:
            err('成册缺少清单 TC: %s' % tid)

    # 逐条落位与来源标记
    ch_by_norm = {c['name']: c for c in chapters}
    for tid, chapter, sid, src in edges:
        rec = book_tcs.get(tid)
        if not rec:
            continue
        if chapter not in ch_names:
            err('清单声明模块章不存在于成册: %s' % chapter)
            continue
        if rec['chapter'] != chapter:
            err('TC %s 实际在「%s」，清单声明模块章「%s」' % (tid, rec['chapter'], chapter))
        if new_ch_kw and new_ch_kw not in rec['chapter']:
            err('TC %s 所在章名不含版本模块标识「%s」: %s' % (tid, new_ch_kw, rec['chapter']))
        if sid is not None:
            if sid not in ch_by_norm[chapter]['sections']:
                err('清单声明小节 %s 不存在于成册章「%s」' % (sid, chapter))
            elif rec['section'] != sid:
                err('TC %s 实际在节 %s，清单声明节 %s' % (tid, rec['section'], sid))
        has_new = new_m in rec['title_line']
        has_rev = rev_m in rec['title_line']
        if src == 'optimization_new' and (not has_new or has_rev):
            err('TC %s 声明优化新增，但标题来源标记不符（new=%s rev=%s）' % (tid, has_new, has_rev))
        elif src == 'baseline_regression' and (not has_rev or has_new):
            err('TC %s 声明原需求回归，但标题来源标记不符（new=%s rev=%s）' % (tid, has_new, has_rev))
        elif src == 'mixed' and (has_new == has_rev):
            err('TC %s 声明 mixed，应恰带一种来源标记（new=%s rev=%s）' % (tid, has_new, has_rev))
    # 小节完整对账（已失效 TC 保留在原章/原节留档，不纳入版本模块清单对账）
    invalid_tcs = {t for t, rec in book_tcs.items() if '〔已失效' in rec['title_line']}
    for mod in modules:
        mchap = _norm_ch(mod.get('chapter', ''))
        if mchap not in ch_by_norm:
            continue
        for sec in mod.get('sections') or []:
            sid = str(sec.get('section_id'))
            if sid not in ch_by_norm[mchap]['sections']:
                continue
            actual = set(ch_by_norm[mchap]['sections'][sid]) - invalid_tcs
            want = set(sec.get('tc_ids') or [])
            if actual != want:
                err('小节 %s 成册 TC 与清单不一致: 缺=%s 多=%s'
                    % (sid, sorted(want - actual)[:8], sorted(actual - want)[:8]))

    # 分章源
    if chapter_dir:
        if not os.path.isdir(chapter_dir):
            err('分章目录不存在: %s' % chapter_dir)
        else:
            src_tcs, src_dup, src_text = parse_chapter_dir(chapter_dir)
            if src_dup:
                err('分章源存在重复 TC: %s' % sorted(set(src_dup))[:10])
            if set(src_tcs) != set(book_tcs):
                err('分章源与成册 TC 集合不一致: 仅分章=%s 仅成册=%s'
                    % (sorted(set(src_tcs) - set(book_tcs))[:8], sorted(set(book_tcs) - set(src_tcs))[:8]))
            if book_rev and '迁移指针' not in src_text:
                err('分章源缺迁移指针（存在原需求回归条时必检）')
    if book_rev and '迁移指针' not in book_text:
        err('成册缺迁移指针（存在原需求回归条时必检）')

    notes.append('成册 TC=%d；清单=%d（新优化标记=%d/原需求回归标记=%d）；基线未变=%d；章=%d；模块=%d'
                 % (len(order), len(all_ids), len(book_new), len(book_rev),
                    len(order) - len(all_ids), len(chapters), len(modules)))
    return errors, notes


def run_check(book, chapter_dir, manifest_path):
    try:
        manifest = json.loads(_read(manifest_path))
        book_text = _read(book)
    except Exception as e:
        return 2, ['[INPUT] 读取/解析失败: %s' % e], []
    errors, notes = validate(manifest, book_text, chapter_dir)
    return (0 if not errors else 1), errors, notes


def selftest():
    d = tempfile.mkdtemp(prefix='vmc_selftest_')
    try:
        def w(p, s):
            with io.open(p, 'w', encoding='utf-8', newline='\n') as f:
                f.write(s)
        book = '''# 册

## 一、基线（1 条）

### 1.1 基线（1 条）

#### TC-B-01 基线一（P0）

| 列 | 内容 |
| --- | --- |

## 二十、12.24 优化需求·查询导出（2 条）

### 20.1 界面列表（1 条）

#### TC-PQR-05 新增列表（P0）【12.24 优化新增】

| 列 | 内容 |
| --- | --- |

### 20.2 原需求回归·导出（1 条）

#### TC-EXP-02 原导出（P0）〔原需求·12.24 回归修订〕

| 列 | 内容 |
| --- | --- |

## 二十二、12.24 优化需求·单仓（1 条）

> 迁移指针：原章详见此处

### 22.1 优化新增·单仓（1 条）

#### TC-PSW-01 单仓新增（P0）【12.24 优化新增】

| 列 | 内容 |
| --- | --- |
'''
        man = {
            'version': '12.24',
            'markers': {'new_title_marker': '【12.24 优化新增】', 'revised_title_marker': '原需求·12.24 回归修订',
                        'new_chapter_contains': '12.24 优化需求'},
            'counts': {'total': 3, 'new': 2, 'revised': 1, 'baseline_unchanged': 1},
            'modules': [
                {'module_id': 'M20', 'chapter': '二十、12.24 优化需求·查询导出', 'tc_ids': ['TC-PQR-05', 'TC-EXP-02'], 'tc_count': 2,
                 'sections': [
                     {'section_id': '20.1', 'source': 'optimization_new', 'tc_ids': ['TC-PQR-05']},
                     {'section_id': '20.2', 'source': 'baseline_regression', 'tc_ids': ['TC-EXP-02']},
                 ]},
                {'module_id': 'M22', 'chapter': '二十二、12.24 优化需求·单仓', 'source': 'mixed',
                 'tc_ids': ['TC-PSW-01'], 'tc_count': 1,
                 'sections': [{'section_id': '22.1', 'source': 'optimization_new', 'tc_ids': ['TC-PSW-01']}]},
            ],
        }
        os.makedirs(os.path.join(d, '章'))
        w(os.path.join(d, '册.md'), book)
        w(os.path.join(d, '章', 'sH_x.md'), book)
        w(os.path.join(d, 'm.json'), json.dumps(man, ensure_ascii=False))
        rc, errors, notes = run_check(os.path.join(d, '册.md'), os.path.join(d, '章'), os.path.join(d, 'm.json'))
        if rc != 0:
            print('[SELFTEST] FAIL good case:', errors)
            return 1
        w(os.path.join(d, '册.md'), book.replace('【12.24 优化新增】', ''))
        rc2, errors2, _ = run_check(os.path.join(d, '册.md'), os.path.join(d, '章'), os.path.join(d, 'm.json'))
        if rc2 != 1:
            print('[SELFTEST] FAIL bad case not detected')
            return 1
        print('[SELFTEST] OK')
        return 0
    finally:
        shutil.rmtree(d, ignore_errors=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description='优化需求版本模块归属校验')
    ap.add_argument('--book')
    ap.add_argument('--chapter-dir')
    ap.add_argument('--manifest')
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.book or not a.manifest:
        ap.error('需要 --book 与 --manifest（或 --selftest）')
    rc, errors, notes = run_check(a.book, a.chapter_dir, a.manifest)
    if a.json:
        print(json.dumps({'ok': rc == 0, 'rc': rc, 'errors': errors, 'notes': notes}, ensure_ascii=False, indent=2))
    else:
        for n in notes:
            print('[NOTE] ' + n)
        if errors:
            for e in errors:
                print('[FAIL] ' + e)
            print('结论：不通过（%d 项）' % len(errors))
        else:
            print('结论：通过')
    return rc


if __name__ == '__main__':
    sys.exit(main())
