"""review_fullcase.py — 复核卡「用例全量数据」提取器（2026-12-26 立）

依据：用户拍板「复核的数据中需要加上用例的所有数据」；正本＝《执行反馈闭环标准_v1》§16.8
「用例全量数据」块（逐字取自用例册正本，禁摘要/改写/省略）。

用法：
  python -X utf8 review_fullcase.py <用例册.md> --tcs TC-QP5-08,TC-QP6-09
  python -X utf8 review_fullcase.py <用例册.md> --tcs-file <ids.txt> [--out <blocks.md>]
输出：每 TC 一段 markdown 块（用例编号/标题/优先级/章节＋前置条件/操作步骤/预期结果/判断依据/测试方法
      ＋用例册 sha16 定位），可直接贴入复核卡（失败用例报告卡 / A2-复核卡）。
退出码：0=全部命中；1=有 TC 在册中找不到（缺块打印到 stderr）。
"""
import argparse
import hashlib
import io
import os
import re
import sys

FIELDS = ('前置条件', '操作步骤', '预期结果', '判断依据', '测试方法')
_TC_HEAD = re.compile(r'^#{2,6}\s*(TC-[A-Za-z0-9]+-[0-9A-Za-z-]+)\s+(.*?)\s*$')
_P_TAIL = re.compile(r'（\s*(P[0-3])\s*）\s*$')
_ROW = re.compile(r'^\|\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*\|\s*(.*?)\s*\|\s*$')


def sha16(path):
    h = hashlib.sha256()
    with io.open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()[:16].upper()


def parse_casebook(path):
    """解析用例册 MD → {TC: {title, p, chapter, fields{}}}；只读取用例条目表五列。"""
    cases = {}
    h2 = h3 = ''
    cur = None
    with io.open(path, encoding='utf-8') as f:
        for raw in f:
            line = raw.rstrip('\n').rstrip('\r')
            s = line.strip()
            m = _TC_HEAD.match(s)
            if m:
                tc, title = m.group(1), m.group(2)
                p = ''
                pm = _P_TAIL.search(title)
                if pm:
                    p = pm.group(1)
                    title = _P_TAIL.sub('', title).strip()
                chapter = ' › '.join(x for x in (h2, h3) if x)
                cur = {'title': title, 'p': p, 'chapter': chapter, 'fields': {}}
                cases[tc] = cur
                continue
            if s.startswith('#'):
                lvl = len(s) - len(s.lstrip('#'))
                txt = s.lstrip('#').strip()
                if lvl <= 2:
                    h2, h3 = txt, ''
                    cur = None
                elif lvl == 3:
                    h3 = txt
                    cur = None
                else:
                    cur = None
                continue
            if cur is not None:
                rm = _ROW.match(s)
                if rm and rm.group(1) not in cur['fields']:
                    cur['fields'][rm.group(1)] = rm.group(2)
    return cases


def render_block(case, tc, book_name, book_sha):
    def cell(v):
        return v.replace('|', '\\|') if v else ''
    title = case['title']
    p = case['p'] or '—'
    chapter = case['chapter'] or '—'
    lines = [
        '**用例全量数据**（逐字取自用例册正本，禁摘要/改写/省略）',
        '',
        '| 字段 | 内容 |',
        '| --- | --- |',
        '| 用例编号 | %s |' % tc,
        '| 标题 | %s |' % cell(title),
        '| 优先级 | %s |' % p,
        '| 所在章节 | %s |' % cell(chapter),
    ]
    for k in FIELDS:
        lines.append('| %s | %s |' % (k, cell(case['fields'].get(k, '')) or '—'))
    lines.append('')
    lines.append('> 用例册正本：`%s`（sha16 `%s`）' % (book_name, book_sha))
    lines.append('')
    return '\n'.join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(prog='review_fullcase.py', description='复核卡「用例全量数据」提取器（闭环§16.8）')
    ap.add_argument('casebook', help='用例册 MD 正本路径')
    ap.add_argument('--tcs', default='', help='逗号分隔 TC 编号')
    ap.add_argument('--tcs-file', default='', help='每行/逗号分隔 TC 编号的文件（UTF-8）')
    ap.add_argument('--out', default='', help='写入文件（UTF-8）；缺省打印到 stdout')
    args = ap.parse_args(argv)

    tcs = [x.strip() for x in args.tcs.split(',') if x.strip()]
    if args.tcs_file:
        with io.open(args.tcs_file, encoding='utf-8') as f:
            for ln in f:
                tcs.extend(x.strip() for x in ln.replace('，', ',').split(',') if x.strip())
    seen, ordered = set(), []
    for tc in tcs:
        if tc not in seen:
            seen.add(tc)
            ordered.append(tc)
    if not ordered:
        print('用法错误：需 --tcs 或 --tcs-file 提供 TC 编号')
        return 2

    cases = parse_casebook(args.casebook)
    book_name = os.path.basename(args.casebook)
    book_sha = sha16(args.casebook)
    blocks, missing, incomplete = [], [], []
    for tc in ordered:
        case = cases.get(tc)
        if not case:
            missing.append(tc)
            continue
        lack = [k for k in FIELDS if not case['fields'].get(k)]
        if lack:
            incomplete.append('%s(缺 %s)' % (tc, '/'.join(lack)))
        blocks.append(render_block(case, tc, book_name, book_sha))

    out_text = '\n'.join(blocks)
    if args.out:
        with io.open(args.out, 'w', encoding='utf-8', newline='\n') as f:
            f.write(out_text)
    else:
        sys.stdout.write(out_text)

    if missing:
        sys.stderr.write('缺 TC（用例册中找不到）：%s\n' % ', '.join(missing))
    if incomplete:
        sys.stderr.write('字段不全（用例册原文缺列，需先补册）：%s\n' % ', '.join(incomplete))
    return 1 if (missing or incomplete) else 0


if __name__ == '__main__':
    sys.exit(main())
