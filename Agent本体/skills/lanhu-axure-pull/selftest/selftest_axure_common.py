# -*- coding: utf-8 -*-
"""直连路线自检（标准 v1.6 §四·C 验收 4/5 的反向用例，R14a）。

用法:
  python selftest_axure_common.py            # 正向：全部通过 = exit 0
  python selftest_axure_common.py --mutate   # 反向：故意关掉隐藏剪除，必须"测试红"= exit 3

合成样例，不含真实需求内容（R14a：样例用合成数据）。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'scripts'))
import axure_common as AC  # noqa: E402

RAW = '''<html><head><style>.x{color:red}</style><script>var a=1;</script></head><body>
<div id="v1"><p>可见段落一</p></div>
<div style="display:none"><p>隐藏段落A</p></div>
<div style="visibility:hidden"><p>隐藏段落B</p></div>
<span style="opacity:0">隐藏段落C</span>
<div hidden><p>隐藏段落D</p></div>
<div style="display:none"><div style="display:block"><p>隐藏子段E</p></div></div>
<p>可见&#x4E00;实体</p>
<img src="images/u1.png"><br>
</body></html>'''

DATA = {'page': {'diagram': {'objects': [
    {'visible': True, 'richText': {'html': '<p>可见对象</p>'}, 'style': {'location': {'x': 1, 'y': 1}}},
    {'visible': False, 'richText': {'html': '<p>隐藏对象</p>'}, 'style': {'location': {'x': 2, 'y': 2}}},
    {'visible': True, 'richText': {'html': '<p style="display:none">可见对象里的隐藏段</p>'},
     'style': {'location': {'x': 3, 'y': 3}}},
]}}}


def collect_failures():
    bad = []

    def ok(cond, msg):
        if not cond:
            bad.append(msg)

    vis_html, dropped = AC.strip_hidden(RAW)
    out = AC.strip_html(vis_html)

    # ① 隐藏子树剪除（四种：display:none / visibility:hidden / opacity:0 / hidden 属性）+ 嵌套
    for w in ('隐藏段落A', '隐藏段落B', '隐藏段落C', '隐藏段落D', '隐藏子段E'):
        ok(w not in out, f'隐藏文字未剪除：{w}')
    ok(dropped == 5, f'剪除计数应为 5（A/B/C/D + E 的父容器），实际 {dropped}')

    # ② 可见内容必须还在
    ok('可见段落一' in out, '可见段落一 丢失')
    ok('可见一实体' in out, 'HTML 实体未还原')
    ok('<img' in vis_html, '可见图片被误剪')

    # ③ <style>/<script> 不得进正文（2026-12-08 修）
    ok('var a=1' not in out, '<script> 混进正文')
    ok('color:red' not in out, '<style> 混进正文')

    # ④ data.js 的 visible:false 对象 + richText 内的隐藏段
    texts = [t[3] for t in AC.page_texts(DATA)]
    ok(texts == ['可见对象'], f'page_texts 应只出可见对象，实际 {texts}')

    # ⑤ 多文档目录隔离
    p_multi = AC.page_paths('o', '页', 'abcdef123456')[0].replace('\\', '/')
    ok(p_multi.endswith('pages/abcdef12/页'), f'多文档未隔离：{p_multi}')
    p_single = AC.page_paths('o', '页', None)[0].replace('\\', '/')
    ok(p_single.endswith('pages/页'), f'单文档路径被改坏：{p_single}')
    return bad


def main():
    mutate = '--mutate' in sys.argv
    if mutate:
        AC._node_hidden = lambda d: False   # 故意弄坏：关掉全部隐藏判断
    bad = collect_failures()
    if mutate:
        if bad:
            print(f'[OK] 反向用例：故意关掉剪除后测试红 {len(bad)} 项（闸门有效）')
            for b in bad:
                print('  -', b)
            return 3
        print('[FAIL] 反向用例没红——测试是假绿，闸门失效')
        return 4
    if bad:
        print(f'[FAIL] {len(bad)} 项')
        for b in bad:
            print('  -', b)
        return 1
    print('[OK] 直连自检全绿（隐藏剪除 4 类 + 实体还原 + style/script + visible:false + 目录隔离）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
