# -*- coding: utf-8 -*-
"""axure_site.py — 自托管 Axure 发布站（start.html 那类站点）拉取页面树 + 正文 + 图片。

适用：`https://<站点>/<项目>/start.html` 这种自行发布的 Axure 原型站（不是蓝湖）。
      典型：axure.houpe.top/v/PQKeGX/、内网 Axure 发布目录。

用法：
  python axure_site.py --base https://axure.houpe.top/v/PQKeGX/ --cookie cookie.txt --outdir out
  python axure_site.py --base ... --cookie ... --outdir out --list-only
  python axure_site.py --base ... --cookie ... --outdir out --page "1_1_1扫描订单号.html"

说明：
  - 页面树来自 data/document.js 里的 $axure.loadDocument({...})；
  - 正文按页面 HTML 抽纯文本（<br>/</p> 转换行），图片按 images/ 相对路径回源下载；
  - 站点若要求登录，把浏览器里复制出来的 Cookie 整串存进 cookie.txt（一行）。
"""
from __future__ import annotations

import argparse
import html as _html
import json
import os
import re
import ssl
import sys
import urllib.parse
import urllib.request

UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def get(url, cookie='', referer=''):
    h = {'User-Agent': UA, 'Accept': '*/*'}
    if cookie:
        h['Cookie'] = cookie
    if referer:
        h['Referer'] = referer
    req = urllib.request.Request(url, headers=h)
    return urllib.request.urlopen(req, timeout=60, context=CTX).read()


def extract_load_document(js: str) -> dict:
    """从 $axure.loadDocument({...}) 里抠出 JSON 对象（按括号配对，字符串感知）。"""
    i = js.find('$axure.loadDocument(')
    if i < 0:
        raise ValueError('document.js 里没有 $axure.loadDocument')
    j = js.find('{', i)
    depth, in_str, esc = 0, False, False
    for k in range(j, len(js)):
        c = js[k]
        if in_str:
            if esc:
                esc = False
            elif c == '\\':
                esc = True
            elif c == '"':
                in_str = False
        else:
            if c == '"':
                in_str = True
            elif c == '{':
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    return json.loads(js[j:k + 1])
    raise ValueError('括号不配对')


def walk(nodes, path=(), out=None):
    out = [] if out is None else out
    for n in nodes or []:
        name = (n.get('pageName') or n.get('name') or '').strip()
        p = path + (name,)
        if n.get('url'):
            out.append({'path': p, 'name': name, 'url': n['url'], 'type': n.get('type')})
        walk(n.get('children'), p, out)
    return out


def print_tree(nodes, depth=0):
    for n in nodes or []:
        name = (n.get('pageName') or n.get('name') or '').strip()
        print('  ' * depth + ('📁 ' if not n.get('url') else '· ') + name)
        print_tree(n.get('children'), depth + 1)


def html_to_text(s: str) -> str:
    s = re.sub(r'<script[\s\S]*?</script>', '', s, flags=re.I)
    s = re.sub(r'<style[\s\S]*?</style>', '', s, flags=re.I)
    s = re.sub(r'<img\b[^>]*>', '\n[[IMG]]\n', s, flags=re.I)
    s = re.sub(r'<br\s*/?>', '\n', s, flags=re.I)
    s = re.sub(r'</(div|p|li|tr|h[1-6]|td|th)>', '\n', s, flags=re.I)
    s = re.sub(r'<[^>]+>', ' ', s)
    s = _html.unescape(s)
    s = re.sub(r'[ \t\u00a0]+', ' ', s)
    return re.sub(r'\n{3,}', '\n\n', s).strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', required=True, help='以 / 结尾，如 https://host/v/XXXX/')
    ap.add_argument('--cookie', help='cookie 文件路径（一行整串）')
    ap.add_argument('--outdir', required=True)
    ap.add_argument('--list-only', action='store_true')
    ap.add_argument('--page', help='只抓某一页（页面文件名）')
    a = ap.parse_args()

    base = a.base if a.base.endswith('/') else a.base + '/'
    cookie = open(a.cookie, encoding='utf-8').read().strip() if a.cookie else ''
    os.makedirs(a.outdir, exist_ok=True)

    doc = extract_load_document(get(base + 'data/document.js', cookie, base + 'start.html').decode('utf-8', 'ignore'))
    json.dump(doc, open(os.path.join(a.outdir, 'document.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    root = doc.get('rootNodes') or (doc.get('sitemap') or {}).get('rootNodes') or []
    pages = walk(root)
    print(f'页面 {len(pages)} 个：')
    print_tree(root)
    if a.list_only:
        return

    targets = [p for p in pages if (not a.page or p['url'] == a.page)]
    if not targets:
        sys.exit(f'[x] 没找到页面 {a.page}')

    for p in targets:
        safe = re.sub(r'[\\/:*?"<>|]', '_', p['url'].replace('.html', ''))
        pdir = os.path.join(a.outdir, 'pages', safe)
        idir = os.path.join(a.outdir, 'images', safe)
        os.makedirs(pdir, exist_ok=True)
        os.makedirs(idir, exist_ok=True)
        try:
            raw = get(base + urllib.parse.quote(p['url']), cookie, base + 'start.html')
        except Exception as e:
            print(f'  ! {p["name"]} 拉取失败: {e}')
            continue
        text_html = raw.decode('utf-8', 'ignore')
        open(os.path.join(pdir, 'page.html'), 'w', encoding='utf-8').write(text_html)
        txt = html_to_text(text_html)
        open(os.path.join(pdir, 'page.txt'), 'w', encoding='utf-8').write(txt)

        imgs = set(re.findall(r'(?:src|data-src)="([^"]*images/[^"]+)"', text_html))
        n = 0
        for rel in imgs:
            url = urllib.parse.urljoin(base + urllib.parse.quote(p['url']), rel)
            fn = os.path.join(idir, os.path.basename(urllib.parse.urlparse(rel).path))
            try:
                open(fn, 'wb').write(get(url, cookie, base))
                n += 1
            except Exception as e:
                print(f'  ! 图 {rel} 失败: {e}')
        print(f'  - {"/".join(p["path"])}  文字 {len(txt)} 字  图 {n} 张')


if __name__ == '__main__':
    main()
