#!/usr/bin/env python3
"""构造 IMP 章六种导入文件（基于官方模板 + 行数据注入）"""
import zipfile, re, os, shutil, subprocess, sys

def mkimp(out_path, rows, extra_strs=None):
    """rows: list of dict {name, cc(费用), flow(流向), sp, cust, biz, op, start, end, segs:[(end,price,min,max)]}"""
    work = '/tmp/imp_build'
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(work)
    subprocess.run(['unzip', '-q', '-o', '/tmp/pp_import_template.xlsx', '-d', work], check=True)
    ss = open(work + '/xl/sharedStrings.xml').read()
    texts = re.findall(r'<t[^>]*>([^<]*)</t>', ss)
    base = len(texts)
    # 需要的新串
    need = []
    def addstr(s):
        if s is None: return None
        if s not in texts:
            texts.append(s); need.append(s)
        return texts.index(s)
    # 先收集所有串
    def collect():
        idx = {}
        for i, r in enumerate(rows):
            idx[i] = {
                'name': addstr(r['name']),
                'cc': addstr(r['cc']),
                'flow': addstr(r['flow']),
                'sp': addstr(r.get('sp')),
                'cust': addstr(r.get('cust')),
                'biz': addstr(r.get('biz')),
                'op': addstr(r.get('op')),
            }
        return idx
    idx = collect()
    # 写 sharedStrings
    new_ss = ss
    for s in need:
        new_ss = new_ss.replace('</sst>', f'<si><t>{s}</t></si></sst>')
    open(work + '/xl/sharedStrings.xml', 'w').write(new_ss)
    # sheet1 行构造
    s1 = open(work + '/xl/worksheets/sheet1.xml').read()
    rowxml = ''
    for i, r in enumerate(rows):
        ix = idx[i]
        cells = f'<c r="A{i+2}" s="3" t="s"><v>{ix["name"]}</v></c>'
        cells += f'<c r="B{i+2}" s="3" t="s"><v>{ix["cc"]}</v></c>'
        cells += f'<c r="C{i+2}" s="3" t="s"><v>{ix["flow"]}</v></c>'
        if ix['sp'] is not None: cells += f'<c r="D{i+2}" s="3" t="s"><v>{ix["sp"]}</v></c>'
        if ix['cust'] is not None: cells += f'<c r="E{i+2}" s="3" t="s"><v>{ix["cust"]}</v></c>'
        if ix['biz'] is not None: cells += f'<c r="F{i+2}" s="3" t="s"><v>{ix["biz"]}</v></c>'
        if ix['op'] is not None: cells += f'<c r="G{i+2}" s="3" t="s"><v>{ix["op"]}</v></c>'
        # Excel 日期序列天数(1970 epoch → +25569 = 1900 epoch; 官方模板 H2=46023=2026-01-01)
        exl_start = r["start"] // 86400000 + 25569
        exl_end = r["end"] // 86400000 + 25569
        cells += f'<c r="H{i+2}" s="4"><v>{exl_start}</v></c>'
        cells += f'<c r="I{i+2}" s="4"><v>{exl_end}</v></c>'
        # 明细 4 段×4 值: J~AA (段1 J,K,L,M 段2 N,O,P,Q...)
        colL = ['J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z','AA','AB','AC','AD']
        for si, seg in enumerate(r.get('segs', [[100, 1.5, None, None]])):
            vals = [0, seg[0], seg[1], seg[2], seg[3]]  # 开始0 结束 单价 最低 最高
            for vi, v in enumerate(vals[:5]):
                if v is None: continue
                ci = si * 5 + vi
                if ci < len(colL):
                    cells += f'<c r="{colL[ci]}{i+2}" s="5"><v>{v}</v></c>'
        rowxml += f'<row r="{i+2}" spans="1:29">{cells}</row>'
    # 替换行2(原模板示例行) 并追加新行
    s1 = re.sub(r'<row r="2"[^>]*>.*?</row>', rowxml if rows else '<row r="2"></row>', s1, count=1, flags=re.S)
    # 若多行: rowxml 已含全部(替换进去了)
    open(work + '/xl/worksheets/sheet1.xml', 'w').write(s1)
    subprocess.run(['zip', '-q', '-r', '-X', out_path, '.'], cwd=work, check=True)
    return out_path

DAY = 86400000
if __name__ == '__main__':
    W = 2114697600000  # 2037-01-05
    # IMP-01: 3 行合法(费用=流量→流向=收操作仓; 业务费→收业务仓), 西安操作仓错键
    mkimp('/tmp/imp01_legal.xlsx', [
        { 'name': 'R11IMP01A', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '西安直营仓', 'start': W, 'end': W+10*DAY, 'segs': [[100, 1.5, None, None]] },
        { 'name': 'R11IMP01B', 'cc': '业务管理费', 'flow': '总部收业务仓', 'sp': '贴单即发', 'op': '西安直营仓', 'start': W+20*DAY, 'end': W+30*DAY, 'segs': [[100, 2.5, 5, 10]] },
        { 'name': 'R11IMP01C', 'cc': '流量管理费', 'flow': '总部收操作仓', 'sp': None, 'op': '成都直营仓', 'start': W+40*DAY, 'end': W+50*DAY, 'segs': [[100, 3.5, None, None]] },
    ])
    print('imp01 ok')
