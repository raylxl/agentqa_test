#!/usr/bin/env python3
"""Validate a daily work content document against the daily-work-content standard."""
import argparse
import os
import re
import sys
from pathlib import Path

REQUIRED_SECTIONS = [
    '## 一、今日概览',
    '## 二、分时段工作明细',
    '## 三、各线当前状态',
    '## 四、今日产出物',
    '## 五、问题、阻塞与待拍板',
    '## 六、明日及后续计划',
    '## 七、口径与备注',
]
REQUIRED_HEADER_FIELDS = ['日期', '最后更新', '记录方式', '涉及需求线', '数据来源']
ALLOWED_STATUS = {
    '已完成', '进行中', '阻塞', '待拍板', '待确认', '待复测',
    '待修复', '待重采', '暂缓', '未开始', '已取消',
}
LINK_RE = re.compile(r'\]\((D:/[^)]+)\)')
SECRET_RE = re.compile(r'(?i)(password|passwd|secret|token)\s*[:=]\s*\S+')


def configure_stdout():
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding='utf-8')
        except Exception:
            pass


def read(path):
    return Path(path).read_text(encoding='utf-8')


def table_rows(block_lines):
    rows = []
    for line in block_lines:
        s = line.strip()
        if not (s.startswith('|') and s.endswith('|')):
            continue
        cells = [c.strip() for c in s.strip('|').split('|')]
        if not cells:
            continue
        if all(set(c) <= set('-: ') for c in cells):
            continue
        rows.append(cells)
    return rows


def section_block(text, heading):
    start = text.find(heading)
    if start == -1:
        return []
    rest = text[start:].splitlines()[1:]
    out = []
    for line in rest:
        if line.startswith('## '):
            break
        out.append(line)
    return out


def main():
    configure_stdout()
    parser = argparse.ArgumentParser(description='Validate a daily work content document.')
    parser.add_argument('--file', required=True)
    parser.add_argument('--index', default='')
    args = parser.parse_args()

    path = Path(args.file)
    checks = []

    def add(ok, name, detail=''):
        checks.append((bool(ok), name, detail))

    if not path.exists():
        add(False, '文件存在', str(path))
        report(checks)
        return

    text = read(path)
    lines = text.splitlines()
    h1 = lines[0].strip() if lines else ''
    m = re.match(r'^(\d{4}-\d{2}-\d{2})_每日工作内容\.md$', path.name)
    add(bool(m), '文件名格式 YYYY-MM-DD_每日工作内容.md', path.name)
    add(h1 == f'# {m.group(1)} 每日工作内容' if m else False, '一级标题以日期开头且与文件名一致', h1)

    # header fields
    head_block = []
    head_text = ''
    for line in lines[1:40]:
        if line.startswith('## '):
            break
        head_block.append(line)
    head_text = '\n'.join(head_block)
    is_skeleton = '自动建档' in head_text
    hdr_rows = table_rows(head_block)
    hdr_keys = {r[0] for r in hdr_rows if len(r) >= 2}
    missing_fields = [f for f in REQUIRED_HEADER_FIELDS if f not in hdr_keys]
    add(not missing_fields, '页头字段齐全', '缺少：' + '、'.join(missing_fields) if missing_fields else '')
    if m:
        date_cell = ''
        for r in hdr_rows:
            if len(r) >= 2 and r[0] == '日期':
                date_cell = r[1]
                break
        add(date_cell == m.group(1), '页头日期与文件名一致', f'页头={date_cell or "空"}')

    # sections exact order
    h2 = [l.strip() for l in lines if l.startswith('## ')]
    add(h2 == REQUIRED_SECTIONS, '七个固定二级标题齐全且顺序正确', '实际：' + '；'.join(h2) if h2 != REQUIRED_SECTIONS else '')

    # links
    links = LINK_RE.findall(text)
    broken = [l for l in links if not os.path.exists(l)]
    add(not broken, '全部 D:/ 链接存在', f'{len(links)} 个链接，缺失：{broken}' if broken else f'{len(links)} 个链接')
    if not links and not is_skeleton:
        add(False, '至少有一条证据链接', '未找到 [名称](D:/...) 链接')
    if is_skeleton:
        add(True, '自动建档骨架模式', '允许暂缺证据链接与空节，待当日收尾补齐')

    # section 5 status vocabulary
    if all(s in h2 for s in REQUIRED_SECTIONS):
        rows = table_rows(section_block(text, '## 五、问题、阻塞与待拍板'))
        data_rows = [r for r in rows if r and r[0] != '序号']
        bad_status = []
        for r in data_rows:
            if len(r) >= 7:
                status = r[-1].strip('` ')
                if status not in ALLOWED_STATUS:
                    bad_status.append(status)
        add(not bad_status, '第五节状态词在允许集合内', '不合规：' + '、'.join(bad_status) if bad_status else f'{len(data_rows)} 行')

    # section 6 priorities
        rows6 = table_rows(section_block(text, '## 六、明日及后续计划'))
        bad_pri = [r[0].strip('` ') for r in rows6 if r and r[0] != '优先级' and r[0].strip('` ') not in ('P0', 'P1', 'P2')]
        add(not bad_pri, '第六节优先级只用 P0/P1/P2', '不合规：' + '、'.join(bad_pri) if bad_pri else '')

    # index
    if args.index:
        idx = Path(args.index)
        if not idx.exists():
            add(False, '索引文件存在', str(idx))
        else:
            idx_text = read(idx)
            row_hit = bool(m and re.search(r'^\|\s*' + re.escape(m.group(1)) + r'\s*\|', idx_text, re.M))
            link_hit = bool(m and path.name in idx_text)
            add(row_hit and link_hit, '索引包含该日期行并链接到本文档', f'日期行={row_hit}，文件名链接={link_hit}')

    # secret warning (does not fail the gate)
    if SECRET_RE.search(text):
        add(True, '脱敏检查（提示）', '检测到疑似凭证键值，请人工确认并移除')

    report(checks)


def report(checks):
    failed = [c for c in checks if not c[0]]
    for ok, name, detail in checks:
        print(('PASS' if ok else 'FAIL') + f' | {name}' + (f' | {detail}' if detail else ''))
    print(f'RESULT: {"PASS" if not failed else "FAIL"} ({len(checks) - len(failed)}/{len(checks)})')
    sys.exit(0 if not failed else 1)


if __name__ == '__main__':
    main()
