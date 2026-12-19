# -*- coding: utf-8 -*-
r"""md_casebook_lint.py — MD 用例册读册契约机检（《MD用例册格式与展示标准_v1》§七）

查的是“写法会不会让用例在 XMind/Excel 里丢失或被截断”，以及规范形态是否写对。
与派生链（xmind_unified_generator_v2.py / md2xlsx_v1.py）用同一条用例行正则，门禁与派生链口径一致；
代码围栏不豁免（派生链同样会把围栏里的用例行、表格行、--- 当正文读）。

级别：
  E 禁用级——任何册都不许（用例整条丢失、字段截断、整册被切错模式）
  W 规范级——新册必须这样写（--strict 下计为错误），存量册只提示

规则码：
  L01 用例行不被派生链识别（编号含小写/下划线、缺合法优先级、前缀不是 TC-）
  L02 表格行未以竖线结尾（右竖线之外有内容，或跨行拼接）
  L03 行内格数不对（字段行应恰两格；格内有半角竖线；用例表格紧贴着别的表格；同块横竖混排）
  L04 字段名不逐字（带冒号、加粗）
  L05 用例标题与它的表格之间有 ---（会把用例拦腰截断）
  L06 非用例表格首格是 TC 编号且含优先级格（Excel 生成链会把整册切错模式）
  L07 章名以 统计/修改记录/版本记录 开头而章内有用例（整章不进派生文件）
  L08 用例块五字段不齐 / 无表格
  W01 横排五列或七列标准行（兼容形态，新册不再写）
  W02 一级标题不是恰好一个（仅 --book）
  W03 使用了五级及更深的标题
  W04 节头不以“章号.节号”开头而节内直接挂有用例（Excel 需求编号改由标题文字生成）
  W05 统计摘要块缺失、读不到总数、或总数不等于实算（仅 --book）
  W06 章/节头声明的条数不等于实算（仅 --book；节的范围含其下小节，与组装引擎同口径）
  W07 格内出现反引号、链接、其它尖括号标签、非小写 <br>（会原样进派生文件）
  W08 标题带说明性尾标（〔已失效…〕除外）
  W09 同册章号形态混用（仅 --book）
  W10 用例表格之后缺空行（下一行紧贴表格）

用法：
  python md_casebook_lint.py <分章md...>              # 分章源：查用例块与章名
  python md_casebook_lint.py <成册md> --book          # 成册：加查一级标题、摘要块、条数、章号形态
  可选：--strict（规范级计为错误，新册用）  --json  --show N（默认列出前 40 条）
退出码：0 无错误；1 有错误。
"""
import argparse
import io
import json
import os
import re
import sys

FIVE = ('前置条件', '操作步骤', '预期结果', '判断依据', '测试方法')
# 与派生链 NEW_CASE_RX 逐字一致
NOTE_TAIL = r'(?:[\s~]*(?:【[^】]*】|〔[^〕]*〕|『[^』]*』))*'
NEW_CASE_RX = re.compile(r'^####\s+(TC-[A-Z0-9][A-Z0-9-]*)\s+(.+?)\s*（(P[0-3])）[\s~]*' + NOTE_TAIL + r'\s*$')
HEADING_RX = re.compile(r'^(#{1,6})\s+(.*)$')
ID_HEAD_RX = re.compile(r'^(TC[-_]\S*|[A-Z][A-Za-z0-9]{1,11}[-_][A-Za-z0-9_-]*\d)(?=\s)')
PRIO_RX = re.compile(r'（P[0-3]）')
TAIL_LABEL_RX = re.compile(r'[【〔『]([^】〕』]*)[】〕』]')
SEC_NUM_RX = re.compile(r'^(?:\d{1,2}|[〇一二三四五六七八九十]+)\.\d+(?:\.\d+)*\s')
NUM_HEAD_RX = re.compile(r'^([0-9〇一二三四五六七八九十]+(?:\.[0-9]+)*)')
CNT_RX = re.compile(r'（(\d+|\?\?)\s*条）')
SEP_CELL_RX = re.compile(r'^-{3,}$')
SKIP_KEYS = ('统计', '修改记录', '版本记录')
LABELISH_RX = re.compile(r'^\**\s*(前置条件|操作步骤|预期结果|判断依据|测试方法)\s*[：:]?\**\s*$')
MARK_RX = re.compile(r'`|\[[^\]]*\]\([^)]+\)|</?[A-Za-z][A-Za-z0-9]*(?:\s[^<>]{0,80})?/?>')
TC_CELL_RX = re.compile(r'^TC-[A-Za-z0-9_-]*\d')
ROW7_RX = re.compile(r'^\|\s*TC[-_][A-Z0-9][A-Z0-9_-]*\s*\|.*\|\s*P[0-3]\s*\|')
SUMMARY_TOTAL_RX = re.compile(r'用例总数\*\*\s*\|\s*\**\s*(\d+)')
# 与 assemble_universal.CN / _norm_num 同值：中文数字章号归一
CN = {'〇': '0', '一': '1', '二': '2', '三': '3', '四': '4', '五': '5', '六': '6', '七': '7', '八': '8', '九': '9',
      '十': '10', '十一': '11', '十二': '12', '十三': '13', '十四': '14', '十五': '15', '十六': '16', '十七': '17',
      '十八': '18', '十九': '19', '二十': '20',
      '二十一': '21', '二十二': '22', '二十三': '23', '二十四': '24', '二十五': '25',
      '二十六': '26', '二十七': '27', '二十八': '28', '二十九': '29', '三十': '30'}

E_CODES = ('L01', 'L02', 'L03', 'L04', 'L05', 'L06', 'L07', 'L08')
BOOK_CODES = ('W02', 'W05', 'W06', 'W09')


def _norm_num(tok):
    parts = tok.split('.')
    parts[0] = CN.get(parts[0], parts[0])
    return '.'.join(parts)


def _cells(line):
    return [c.strip() for c in line.strip().strip('|').split('|')]


def _label(cell):
    m = LABELISH_RX.match(cell or '')
    return m.group(1) if m else None


def _mark(s):
    """格内第一个会原样进派生文件的标记；小写 <br>、<br/> 不算。"""
    for m in MARK_RX.finditer(s):
        if m.group(0) not in ('<br>', '<br/>'):
            return m.group(0)
    return None


def read_lines(path):
    return io.open(path, encoding='utf-8-sig').read().replace('\r\n', '\n').split('\n')


def lint_lines(lines, fname, mode='part', strict=False):
    """返回 issues 列表：{sev, code, file, line, tc, msg}。sev=E/W（strict 下 W 升为 E）。"""
    issues = []
    book = (mode == 'book')

    def add(code, ln, tc, msg):
        sev = 'E' if code in E_CODES else 'W'
        if strict and sev == 'W':
            sev = 'E'
        issues.append({'sev': sev, 'code': code, 'file': fname, 'line': ln, 'tc': tc or '', 'msg': msg})

    # cur=用例标题行号；gap=用例表格之后见过空行；last_row=最后一行表格的行号；mark=首个带标记的表格行；
    # rowerr=块内已有行级错误（此时“缺字段”是它的后果，不重复报）
    st = {'cur': None, 'id': '', 'fields': {}, 'form': None, 'table': False, 'mark': None, 'last_row': None, 'gap': False,
          'rowerr': False}
    # chap=当前章 {ln, n, decl, skip, style, gen}；secs=节记录 [{ln, key, decl, n, bad, text, gen}]；sec=当前节
    chap = None
    secs = []
    sec = None
    styles = {}
    h1 = 0
    total = 0
    row7_seen = False
    gen = 0                  # 章序号：节的作用范围不跨章

    def close_block(ln):
        c = st['cur']
        if c is None:
            return
        if not st['table']:
            add('L08', c, st['id'], '用例块内无表格')
        else:
            miss = [f for f in FIVE if f not in st['fields']]
            if miss and not st['rowerr']:
                add('L08', c, st['id'], '五字段不齐，缺：' + '、'.join(miss))
            if st['form'] == 'h':
                add('W01', c, st['id'], '横排（兼容形态），新册不再写')
            if st['mark'] is not None:
                add('W07', st['mark'], st['id'], '格内有反引号/链接/其它尖括号标签/非小写 <br>，会原样进派生文件')
            if ln == (st['last_row'] or 0) + 1:
                add('W10', st['last_row'], st['id'], '用例表格之后缺空行（下一行紧贴表格）')
        if chap is not None:
            chap['n'] += 1
        if sec is not None:
            sec['n'] += 1
        st.update(cur=None, id='', fields={}, form=None, table=False, mark=None, last_row=None, gap=False, rowerr=False)

    def close_chapter():
        nonlocal chap, sec
        sec = None
        if chap is not None:
            if chap['n'] > 0:
                if chap['skip']:
                    add('L07', chap['ln'], '', '章名以“统计/修改记录/版本记录”开头而章内有用例，整章不进派生文件')
                if chap['style']:
                    styles[chap['style']] = styles.get(chap['style'], 0) + 1
            if book and chap['n'] > 0 and chap['decl'] is not None and chap['decl'].isdigit() \
                    and int(chap['decl']) != chap['n']:
                add('W06', chap['ln'], '', '章头声明 %s 条，实际 %d 条' % (chap['decl'], chap['n']))
        chap = None

    for idx, raw in enumerate(lines, 1):
        s = raw.rstrip('\r')
        t = s.strip()
        m_h = HEADING_RX.match(s)
        if m_h:
            level, text = len(m_h.group(1)), m_h.group(2).strip()
            close_block(idx)
            if level == 1:
                if book:
                    h1 += 1
            elif level == 2:
                close_chapter()
                gen += 1
                name = re.sub(r'（\d+条）', '', text)
                m_cnt = CNT_RX.search(text)
                m_cn = re.match(r'^([〇一二三四五六七八九十]+)、', text)
                m_num = re.match(r'^(\d{2})、', text)
                chap = {'ln': idx, 'n': 0, 'decl': m_cnt.group(1) if m_cnt else None,
                        'skip': name.startswith(SKIP_KEYS),
                        'style': '中文数字' if m_cn else ('两位数字' if m_num else None), 'gen': gen}
            elif level == 3:
                m_cnt = CNT_RX.search(text)
                m_num = NUM_HEAD_RX.match(text)
                sec = {'ln': idx, 'key': _norm_num(m_num.group(1)) if m_num else None,
                      'decl': m_cnt.group(1) if m_cnt else None, 'n': 0,
                      'bad': not SEC_NUM_RX.match(text), 'text': text, 'gen': gen}
                secs.append(sec)
            elif level >= 5:
                add('W03', idx, '', '使用五级及更深的标题（#### 只用于用例）')
            else:
                # 四级标题：用例行
                m_c = NEW_CASE_RX.match(s)
                if m_c:
                    total += 1
                    m_tail = re.search(r'（P[0-3]）([\s~]*(?:【[^】]*】|〔[^〕]*〕|『[^』]*』)*)\s*$', s)
                    extra = [x for x in TAIL_LABEL_RX.findall(m_tail.group(1)) if not x.startswith('已失效')] if m_tail else []
                    if extra:
                        add('W08', idx, m_c.group(1), '标题带说明性尾标：%s' % '；'.join(extra)[:60])
                    st.update(cur=idx, id=m_c.group(1))
                else:
                    m_id = ID_HEAD_RX.match(text)
                    if m_id and not m_id.group(1).startswith('PRE'):
                        if not PRIO_RX.search(text):
                            msg = '标题行缺合法优先级（P0~P3，全角括号），用例不进派生文件'
                        elif not re.match(r'^TC-[A-Z0-9][A-Z0-9-]*$', m_id.group(1)):
                            msg = '编号含小写字母、下划线，或前缀不是 TC-，用例不进派生文件'
                        else:
                            msg = '标题行不符合用例行格式（编号、标题、优先级之间用空格隔开），用例不进派生文件'
                        add('L01', idx, m_id.group(1), msg)
                        st.update(cur=idx, id=m_id.group(1))
            continue

        if t == '---':
            if st['cur'] is not None:
                if not st['table']:
                    add('L05', idx, st['id'], '用例标题与它的表格之间有 ---，会把用例拦腰截断')
                close_block(idx)
            continue

        if not t:
            if st['table']:
                st['gap'] = True
            continue

        if s.startswith('|'):
            if st['cur'] is None or (st['gap'] and st['table']):
                # 用例表格之后隔空行出现的独立表格（对照表、台账等）：不属用例块；只防 Excel 生成链切错模式
                close_block(idx)
                cells0 = _cells(s)
                if ROW7_RX.match(s) and cells0 and TC_CELL_RX.match(cells0[0]):
                    if len(cells0) == 7:
                        if not row7_seen:
                            row7_seen = True
                            add('W01', idx, '', '出现七列标准行（兼容形态），新册不再写')
                    else:
                        add('L06', idx, '', '非用例表格首格是 TC 编号且含优先级格，Excel 生成链会把整册切错模式')
                continue
            if not s.rstrip().endswith('|'):
                add('L02', idx, st['id'], '表格行未以竖线结尾（右竖线之外有内容或跨行拼接），字段会被截断或吃进后文')
                st['rowerr'] = True
            cells = _cells(s)
            n = len(cells)
            st['table'] = True
            st['last_row'] = idx
            if st['mark'] is None:
                mk = _mark(s)
                if mk:
                    st['mark'] = idx
            if n == 5 and tuple(cells) == FIVE:
                if st['form'] == 'v':
                    add('L03', idx, st['id'], '同一用例块内横排、竖排混写')
                st['form'] = 'h'
                continue
            if n and all(SEP_CELL_RX.match(c) for c in cells):
                continue
            if n == 2 and cells[0] in ('列', '内容'):
                continue
            lab = _label(cells[0]) if cells else None
            if lab:
                if cells[0] != lab:
                    add('L04', idx, st['id'], '字段名不逐字：%r（不带冒号、不加粗；派生链读不到该字段）' % cells[0])
                    st['rowerr'] = True
                if st['form'] == 'h':
                    add('L03', idx, st['id'], '同一用例块内横排、竖排混写')
                st['form'] = st['form'] or 'v'
                if n == 2:
                    st['fields'][lab] = True
                else:
                    add('L03', idx, st['id'], '「%s」行应恰好两格，实际 %d 格（格内有半角竖线或右竖线之外写了内容），派生链只取第一段' % (lab, n))
                    st['rowerr'] = True
                continue
            if st['form'] == 'h' and n == 5:
                for f in FIVE:
                    st['fields'][f] = True
                continue
            add('L03', idx, st['id'], '用例表格紧贴着别的表格行（%d 格），会被派生链当成用例表读取；中间空一行或加标题隔开' % n)
            st['rowerr'] = True
            continue
        # 其它普通文字：不计
    close_block(len(lines) + 2)
    close_chapter()

    # 节头：形态（W04）与条数（W06）。节的范围=本节直接用例+其后节号以“本节号.”开头的各节，与组装引擎回填口径一致
    for i, x in enumerate(secs):
        if x['n'] > 0 and x['bad']:
            add('W04', x['ln'], '', '节头不以“章号.节号”开头而节内有用例：%s' % x['text'][:30])
        if not book or x['decl'] is None or not x['decl'].isdigit():
            continue
        n = x['n']
        if x['key']:
            for y in secs[i + 1:]:
                if y['gen'] == x['gen'] and y['key'] and (y['key'] == x['key'] or y['key'].startswith(x['key'] + '.')):
                    n += y['n']
                else:
                    break
        if n > 0 and int(x['decl']) != n:
            add('W06', x['ln'], '', '节头声明 %s 条，实际 %d 条' % (x['decl'], n))

    if book:
        if h1 != 1:
            add('W02', 1, '', '一级标题 %d 个，应恰好一个（成册标题）' % h1)
        for i, l in enumerate(lines, 1):
            if re.match(r'^#{2,3}\s', l) and re.search(r'（\?\?\s*条）', l):
                add('W06', i, '', '条数占位「??」没有被回填（该章/节没有用例时，删掉占位）')
        text = '\n'.join(lines)
        if '用例册统计摘要' not in text:
            add('W05', 1, '', '文件头缺「用例册统计摘要」块')
        else:
            m_tot = SUMMARY_TOTAL_RX.search(text)
            if not m_tot:
                add('W05', 1, '', '统计摘要块里读不到「用例总数」')
            elif int(m_tot.group(1)) != total:
                add('W05', 1, '', '统计摘要写总数 %s，实际 %d' % (m_tot.group(1), total))
        used = [k for k in styles if k]
        if len(used) > 1:
            add('W09', 1, '', '同册章号形态混用：%s' % '、'.join('%s×%d章' % (k, styles[k]) for k in used))
    return issues


def lint_file(path, mode='part', strict=False):
    return lint_lines(read_lines(path), os.path.basename(path), mode=mode, strict=strict)


def lint_files(paths, mode='part', strict=False):
    out = []
    for p in paths:
        out.extend(lint_file(p, mode=mode, strict=strict))
    return out


def summarize(issues):
    n_e = sum(1 for x in issues if x['sev'] == 'E')
    n_w = sum(1 for x in issues if x['sev'] == 'W')
    by = {}
    for x in issues:
        k = (x['sev'], x['code'])
        by[k] = by.get(k, 0) + 1
    return n_e, n_w, by


def dist_text(issues):
    _, _, by = summarize(issues)
    return '  '.join('%s%s×%d' % (k[0], k[1], v) for k, v in sorted(by.items())) or '无'


def main():
    ap = argparse.ArgumentParser(description='MD 用例册读册契约机检')
    ap.add_argument('paths', nargs='+')
    ap.add_argument('--book', action='store_true', help='成册模式（单文件默认即成册模式）')
    ap.add_argument('--part', action='store_true', help='分章源模式（多文件默认即分章模式）')
    ap.add_argument('--strict', action='store_true', help='规范级计为错误（新册用）')
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--show', type=int, default=40)
    a = ap.parse_args()
    if a.book:
        mode = 'book'
    elif a.part:
        mode = 'part'
    else:
        mode = 'book' if len(a.paths) == 1 else 'part'
    issues = lint_files(a.paths, mode=mode, strict=a.strict)
    try:
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
    except (AttributeError, ValueError, OSError):
        pass
    if a.json:
        print(json.dumps(issues, ensure_ascii=False, indent=1))
    else:
        n_e, n_w, _ = summarize(issues)
        for x in issues[:a.show]:
            print('[%s] %s\t%s:%s\t%s\t%s' % (x['sev'], x['code'], x['file'], x['line'], x['tc'], x['msg']))
        if len(issues) > a.show:
            print('… 另有 %d 条未列出（--show N 可多看）' % (len(issues) - a.show))
        print('读册契约机检：错误 %d，提醒 %d｜%s｜模式=%s%s' % (
            n_e, n_w, dist_text(issues), mode, '（严格：规范级计为错误）' if a.strict else ''))
    sys.exit(1 if any(x['sev'] == 'E' for x in issues) else 0)


if __name__ == '__main__':
    main()
