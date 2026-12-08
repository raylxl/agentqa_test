# -*- coding: utf-8 -*-
"""lanhu_quickshare.py — 蓝湖 quickShare 短链免登录拉取 axure 原型（不需要浏览器/登录态）。

用法：
  python lanhu_quickshare.py --sid qX5rUMb7 --outdir out
  python lanhu_quickshare.py --url "https://lanhuapp.com/link/#/invite?sid=xxx" --outdir out
  python lanhu_quickshare.py --sid xxx --outdir out --list-only          # 只看页面树
  python lanhu_quickshare.py --sid xxx --outdir out --under 品控对接快运  # 只下这个文件夹
  python lanhu_quickshare.py --sid xxx --outdir out --only "a.html,b.html"

产出：
  out/axure.json                 原型文档树
  out/pages/<页>/                 每页 html.txt / data.js / data.json / text.txt
  out/images/<页>/                每页图片（SVG 内嵌 PNG 已抽出）
  out/composed/<页>.png           碎片图按坐标拼版（有坐标时）
  out/manifest.json + out/README.md

不适用：https://lanhuapp.com/web/#/item/project/product?...&share_type=quickShare
        那是应用内地址，服务端返 418，必须登录态（见 SKILL.md 的路线 B）。
"""
from __future__ import annotations

import argparse
import http.cookiejar
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import axure_common as AC

API = 'https://lanhuapp.com/api'
OSS = 'https://lanhu-axure-file.oss-cn-beijing.aliyuncs.com/'


def opener():
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj),
                                     urllib.request.HTTPSHandler(context=AC.CTX))
    op.addheaders = [('User-Agent', AC.UA), ('Referer', 'https://lanhuapp.com/link/'),
                     ('Origin', 'https://lanhuapp.com')]
    return op


def call(op, url, method='GET', body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={'Content-Type': 'application/json',
                                          'Accept': 'application/json, text/plain, */*'})
    try:
        r = op.open(req, timeout=60)
        return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def resolve(op, sid):
    st, d = call(op, f'{API}/share/url/resolve', 'POST', {'short_id': sid})
    info = (json.loads(d).get('data') or {})
    if not info.get('project_id'):
        sys.exit(f'[x] resolve 失败 status={st} body={d[:300]!r}')
    return info


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sid')
    ap.add_argument('--url')
    ap.add_argument('--outdir', required=True)
    ap.add_argument('--list-only', action='store_true')
    ap.add_argument('--under', help='只下这个 sitemap 文件夹（含子级）')
    ap.add_argument('--only', help='逗号分隔的页面 url 白名单')
    a = ap.parse_args()

    sid = a.sid
    if not sid and a.url:
        m = re.search(r'sid=([\w-]+)', a.url)
        sid = m.group(1) if m else None
    if not sid:
        sys.exit('需要 --sid 或 --url（形如 https://lanhuapp.com/link/#/invite?sid=xxx）')

    os.makedirs(a.outdir, exist_ok=True)
    op = opener()

    # 1) resolve
    info = resolve(op, sid)
    pid, tid = info['project_id'], info['team_id']
    print(f'[1/5] 项目 {pid}  团队 {tid}')

    # 2) 项目里的 axure 文档
    st, d = call(op, f'{API}/project/project_info?pid={pid}&types=axure')
    axures = (json.loads(d).get('result') or {}).get('axures') or []
    if not axures:
        sys.exit('[x] 该项目下没有 axure 文档')
    print('[2/5] axure 文档: ' + ', '.join(f"{x['name']}({x['id'][:8]})" for x in axures))

    manifest = {'project': info, 'docs': []}
    for doc in axures:
        # 3) 版本 → json_url
        st, d = call(op, f'{API}/project/image?team_id={tid}&project_id={pid}&image_id={doc["id"]}')
        detail = json.loads(d).get('result') or {}
        vers = detail.get('versions') or []
        if not vers:
            print(f'  ! {doc["name"]} 无版本，跳过')
            continue
        v = vers[0]
        print(f'[3/5] {doc["name"]} 版本={v.get("version_info")} data={json.dumps(v.get("version_info"), ensure_ascii=False)}')
        doc_json = json.loads(AC.raw_get(v['json_url']))
        # 多文档项目：每份文档各落一个 json，避免后一份覆盖前一份（2026-12-08 实测：财务需求2023 把 2026 覆盖了）
        doc_json_name = 'axure.json' if len(axures) == 1 else f'axure_{doc["id"][:8]}.json'
        json.dump(doc_json, open(os.path.join(a.outdir, doc_json_name), 'w', encoding='utf-8'),
                  ensure_ascii=False, indent=1)

        root = (doc_json.get('sitemap') or {}).get('rootNodes') or []
        pages = AC.walk_sitemap(root)
        print(f'[4/5] 页面树（{len(pages)} 个叶子页）：')
        AC.print_tree(root)

        if a.list_only:
            # list-only 也要进 manifest（旧版 continue 掉了 → manifest.docs 恒为空、README 只有两行）
            manifest['docs'].append({'doc': doc['name'], 'version': v.get('version_info'), 'json_url': v['json_url'],
                                     'pages': [{'name': p['name'], 'path': '/'.join(p['path']), 'url': p['url'],
                                                'kind': '(list-only)', 'images': 0, 'texts': 0, 'composed': None}
                                               for p in pages]})
            continue

        # 4) 选页
        if a.under:
            node = AC.find_subtree(root, a.under)
            if not node:
                print(f'  - 跳过：找不到文件夹「{a.under}」')
                continue
            pages = AC.walk_sitemap([node])
        if a.only:
            want = {x.strip() for x in a.only.split(',')}
            pages = [p for p in pages if p['url'] in want]
        if not pages:
            print('  - 跳过：该文档没有命中的页面')
            continue

        # 5) 逐页落盘
        recs = []
        for p in pages:
            meta = (doc_json.get('pages') or {}).get(p['url']) or {}
            if not meta:
                print(f'  ! {p["name"]} 不在 pages 索引里，跳过')
                continue
            safe = AC.safe(p['url'].replace('.html', ''))
            # 多文档项目按 docid 前 8 位隔离（标准 v1.6 §四·C 验收 5）：6 份文档实测 1045 个同名页面 url，
            # 不隔离 pages/<url>/ 会互相覆盖（财务需求2023 的「流程图.html」吃掉别家）
            pdir, idir, composed_path = AC.page_paths(a.outdir, safe, doc['id'] if len(axures) > 1 else None)
            os.makedirs(pdir, exist_ok=True)
            os.makedirs(idir, exist_ok=True)

            mp = json.loads(AC.raw_get(OSS + meta['mapping_md5']))
            for kind in ('html', 'dataJs'):
                try:
                    blob = AC.raw_get(OSS + meta[kind]['sign_md5'])
                    open(os.path.join(pdir, kind + '.txt'), 'wb').write(blob)
                except Exception as e:
                    print(f'  ! {p["name"]} {kind} 下载失败: {e}')

            n_img = 0
            for rel, m in (mp.get('images') or {}).items():
                try:
                    blob = AC.raw_get(OSS + m['sign_md5'])
                except Exception as e:
                    print(f'  ! 图 {rel} 失败: {e}')
                    continue
                AC.save_image(blob, os.path.join(idir, os.path.splitext(os.path.basename(rel))[0]))
                n_img += 1

            data = None
            dpath = os.path.join(pdir, 'dataJs.txt')
            if os.path.exists(dpath):
                try:
                    data = AC.load_data_js(open(dpath, encoding='utf-8', errors='ignore').read())
                    json.dump(data, open(os.path.join(pdir, 'data.json'), 'w', encoding='utf-8'),
                              ensure_ascii=False, indent=1)
                except Exception as e:
                    print(f'  ! {p["name"]} data.js 解析失败: {e}')

            texts, composed, html_text = [], None, ''
            if data:
                texts = AC.page_texts(data)
                with open(os.path.join(pdir, 'text.txt'), 'w', encoding='utf-8') as f:
                    for y, x, ft, t in texts:
                        f.write(f'[y={y:.0f} x={x:.0f} {ft}] {t}\n')
                if n_img and len(texts) == 0:
                    os.makedirs(os.path.dirname(composed_path), exist_ok=True)
                    composed = AC.compose(data, idir, composed_path)

            # HTML 兜底（2026-12-08 实测「余额不足短信提醒 1.13」）：axure 导出页的文字可能不在 data.js 的 richText 里，
            # 只在生成 HTML 的 span 中（实体转义），旧版会判成"空页"→ 漏内容。路线 C 一直有这层兜底，quickShare 补齐。
            hidden_dropped = 0
            if not texts:
                hp = os.path.join(pdir, 'html.txt')
                if os.path.exists(hp):
                    _raw_html = open(hp, encoding='utf-8', errors='ignore').read()
                    # 隐藏子树先剪（标准 v1.6 §四·C 验收 4）：display:none / visibility:hidden / opacity:0
                    # 实测「报价时效查询」有 141 个 display:none、表头重复 3 次；不过滤=隐藏层文字混进正文
                    _vis_html, hidden_dropped = AC.strip_hidden(_raw_html)
                    html_text = AC.strip_html(_vis_html)
                    # 折叠 axure 的空白占位行（每段 <p><span> </span></p> 会留一行空格），连续空行压成一行
                    _clean, _prev_blank = [], False
                    for _ln in html_text.splitlines():
                        _t = _ln.strip()
                        if not _t:
                            if _clean and not _prev_blank:
                                _clean.append('')
                            _prev_blank = True
                            continue
                        _clean.append(_t)
                        _prev_blank = False
                    html_text = '\n'.join(_clean).strip()
                    if html_text:
                        open(os.path.join(pdir, 'text_html.txt'), 'w', encoding='utf-8').write(html_text)

            n_plain = len([l for l in html_text.splitlines() if l.strip()]) if html_text else 0
            # 纯图页判据必须排除 HTML 兜底文字（2026-12-08 实测「报价时效查询」：data.js 无文字但 HTML 有 308 行，
            # 旧判据 n_img>0 且 texts==0 直接判成纯图页，把兜底正文吞了）
            kind = ('纯图页' if (n_img and not texts and not html_text) else
                    ('文字页' if texts else ('文字页(HTML兜底)' if html_text else '空页')))
            recs.append({'name': p['name'], 'path': '/'.join(p['path']), 'url': p['url'],
                         'kind': kind, 'images': n_img, 'texts': len(texts) or n_plain,
                         'text_source': 'data.js' if texts else ('html' if html_text else '-'),
                         'hiddenDropped': hidden_dropped,
                         'composed': composed})
            print(f'  - {"/".join(p["path"])}  图{n_img} 文{len(texts) or n_plain}  隐藏剪除{hidden_dropped}  {kind}')

        manifest['docs'].append({'doc': doc['name'], 'version': v.get('version_info'),
                                 'json_url': v['json_url'], 'pages': recs})

    json.dump(manifest, open(os.path.join(a.outdir, 'manifest.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1)

    # README
    lines = ['# 蓝湖原型拉取结果', '', f'- 来源：quickShare sid={sid}', '']
    for doc in manifest['docs']:
        lines += [f'## {doc["doc"]}（{doc["version"]}）', '',
                  '| 页面 | 类别 | 图 | 文字 | 隐藏剪除 |', '| --- | --- | --- | --- | --- |']
        for r in doc['pages']:
            lines.append(f'| {r["path"]} | {r["kind"]} | {r["images"]} | {r["texts"]} | {r.get("hiddenDropped", "-")} |')
        lines.append('')
    open(os.path.join(a.outdir, 'README.md'), 'w', encoding='utf-8').write('\n'.join(lines))
    print(f'[5/5] 完成 → {a.outdir}（manifest.json / README.md）')


if __name__ == '__main__':
    main()
