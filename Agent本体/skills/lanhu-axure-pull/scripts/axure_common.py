# -*- coding: utf-8 -*-
"""axure_common.py — Axure 原型文档 JSON 的解析与资源落地（蓝湖/自托管发布站共用）。

Axure 发布产物的统一形状（蓝湖把每个对象重命名成 sign_md5 平铺在 OSS）：
  document.json  {"pages": {"<page>.html": {"html": {"sign_md5"}, "dataJs": {"sign_md5"},
                                             "mapping_md5": "md5__xxx.json"}},
                  "sitemap": {"rootNodes": [...]}}
  mapping.json   {"images": {"images/<page>/u0.svg": {"sign_md5": "md5__yyy.svg"}},
                  "styles": {...}, "scripts": {...}, "html": {...}, "dataJs": {...}}
  data.js        $axure.loadCurrentPage(lanhu_Axure_Mapping_Data({...}))
"""
from __future__ import annotations

import base64
import html as _html
import json
import os
import re
import ssl
import urllib.request
from html.parser import HTMLParser

UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def raw_get(url: str, referer: str = 'https://lanhuapp.com/', timeout: int = 90) -> bytes:
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Referer': referer})
    return urllib.request.urlopen(req, timeout=timeout, context=CTX).read()


def safe(name: str) -> str:
    return re.sub(r'[\\/:*?"<>|]', '_', name)


# ---------------------------------------------------------------- 页面树
def walk_sitemap(nodes, path=(), out=None):
    out = [] if out is None else out
    for n in nodes or []:
        name = (n.get('pageName') or n.get('name') or '').strip()
        p = path + (name,)
        if n.get('type') == 'Wireframe' and n.get('url'):
            out.append({'path': p, 'name': name, 'url': n['url']})
        walk_sitemap(n.get('children'), p, out)
    return out


def print_tree(nodes, depth=0):
    for n in nodes or []:
        name = (n.get('pageName') or n.get('name') or '').strip()
        t = n.get('type') or ''
        mark = '  ' if t == 'Folder' else '· '
        print('  ' * depth + mark + name + ('' if t == 'Folder' else f'   [{n.get("url")}]'))
        print_tree(n.get('children'), depth + 1)


def find_subtree(root_nodes, name):
    """按名字找节点（含子树），找不到返回 None。"""
    for n in root_nodes or []:
        if (n.get('pageName') or '').strip() == name:
            return n
        got = find_subtree(n.get('children'), name)
        if got:
            return got
    return None


# ---------------------------------------------------------------- data.js
def load_data_js(text: str) -> dict:
    m = re.search(r'\(\s*(\{.*\})\s*\)\s*;?\s*$', text, re.S) or re.search(r'(\{.*\})', text, re.S)
    if not m:
        raise ValueError('data.js 里找不到 JSON 对象')
    return json.loads(m.group(1))


def strip_html(s: str) -> str:
    # 先掐掉非正文块：axure 生成页把 @font-face 和引导 JS 直接内联在 HTML 里，
    # 旧版只做标签剥离 → CSS/JS 全被当正文（2026-12-08「余额不足短信提醒 1.13」实测）
    s = re.sub(r'<script\b[^>]*>.*?</script\s*>', ' ', s, flags=re.I | re.S)
    s = re.sub(r'<style\b[^>]*>.*?</style\s*>', ' ', s, flags=re.I | re.S)
    s = re.sub(r'<!--.*?-->', ' ', s, flags=re.S)
    s = re.sub(r'<br\s*/?>', '\n', s, flags=re.I)
    s = re.sub(r'</(p|div|li|h[1-6]|tr)>', '\n', s, flags=re.I)
    s = re.sub(r'</t[dh]>', ' | ', s, flags=re.I)
    s = re.sub(r'<[^>]+>', '', s)
    s = _html.unescape(s)
    s = re.sub(r'[ \t\u00a0]+', ' ', s)
    return re.sub(r'\n{3,}', '\n\n', s).strip()


def page_texts(page_data: dict):
    """抽出页面里的文字对象（按 y,x 排序）。返回 [(y, x, 类型, 文本)]。

    2026-12-08（标准 v1.6 §四·C 验收 4）：`visible:false` 的对象整棵跳过——
    axure 把默认收起的面板/弹窗/自适应视图都留在 data.js 里，不过滤会把隐藏层文字
    混进正文（实测「报价时效查询」表头出现 3 次、读者无法分辨归属）。
    """
    out = []

    def walk(objs):
        for o in objs or []:
            if o.get('visible') is False:
                continue          # 父不可见 → 子全部不可见，整棵剪掉
            rt = o.get('richText') or {}
            if isinstance(rt, dict) and rt.get('html'):
                vis, _ = strip_hidden(rt['html'])
                t = strip_html(vis)
                if t:
                    loc = (o.get('style') or {}).get('location') or {}
                    out.append((loc.get('y', 0), loc.get('x', 0), o.get('friendlyType') or o.get('type'), t))
            elif isinstance(o.get('text'), str) and o['text'].strip():
                loc = (o.get('style') or {}).get('location') or {}
                out.append((loc.get('y', 0), loc.get('x', 0), o.get('friendlyType') or o.get('type'), o['text']))
            walk(o.get('objects'))
            for st in ((o.get('dynamicPanel') or {}).get('states') or []):
                walk((st.get('diagram') or {}).get('objects'))

    walk((page_data.get('page', {}).get('diagram') or {}).get('objects'))
    out.sort(key=lambda t: (t[0], t[1]))
    return out


def page_images(page_data: dict):
    """返回 [(x, y, w, h, 相对路径)]，用于拼版。不可见对象同样跳过（标准 v1.6）。"""
    items = []

    def walk(objs):
        for o in objs or []:
            if o.get('visible') is False:
                continue
            st = o.get('style') or {}
            loc = st.get('location') or {}
            sz = st.get('size') or {}
            for _, v in (o.get('images') or {}).items():
                items.append((loc.get('x', 0), loc.get('y', 0), sz.get('width', 0), sz.get('height', 0), v))
            walk(o.get('objects'))

    walk((page_data.get('page', {}).get('diagram') or {}).get('objects'))
    return items


# ---------------------------------------------------------- 隐藏子树剪除（标准 v1.6）
_VOID = {'br', 'img', 'input', 'meta', 'link', 'hr', 'source', 'area', 'base',
         'col', 'embed', 'param', 'track', 'wbr'}


def _style_hidden(style: str) -> bool:
    s = (style or '').replace(' ', '').replace('\t', '').lower()
    if 'display:none' in s:
        return True
    if 'visibility:hidden' in s:
        return True
    if re.search(r'opacity:0(\.0+)?(;|$)', s):
        return True
    return False


def _node_hidden(attrs: dict) -> bool:
    """单个标签是否隐藏（style 三态 + HTML5 hidden 属性）。反向用例整体替换本函数。"""
    return _style_hidden(attrs.get('style', '')) or ('hidden' in attrs)


class _VisibleHTML(HTMLParser):
    """把 HTML 里不可见的子树整块剪掉（display:none / visibility:hidden / opacity:0 / hidden 属性）。"""

    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.buf = []
        self.hidden = 0     # >0 表示当前在某棵隐藏子树里
        self.dropped = 0    # 剪掉的隐藏子树数（写进 manifest，作为验收证据）

    def _attrs(self, attrs):
        return ''.join(f' {k}="{v}"' if v is not None else f' {k}' for k, v in attrs)

    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        hidden = _node_hidden(d)
        if hidden:
            if self.hidden == 0:
                self.dropped += 1
            if tag not in _VOID:
                self.hidden += 1
            return
        if self.hidden:
            return
        self.buf.append(f'<{tag}{self._attrs(attrs)}>')

    def handle_startendtag(self, tag, attrs):
        d = dict(attrs)
        if self.hidden or _node_hidden(d):
            return
        self.buf.append(f'<{tag}{self._attrs(attrs)}/>')

    def handle_endtag(self, tag):
        if self.hidden:
            if tag not in _VOID:
                self.hidden -= 1
            return
        self.buf.append(f'</{tag}>')

    def handle_data(self, data):
        if not self.hidden:
            self.buf.append(data)

    def handle_entityref(self, name):
        if not self.hidden:
            self.buf.append(f'&{name};')

    def handle_charref(self, name):
        if not self.hidden:
            self.buf.append(f'&#{name};')


def strip_hidden(html_text: str):
    """返回 (可见 HTML, 剪掉的隐藏子树数)。反向用例见 selftest/selftest_axure_common.py。"""
    p = _VisibleHTML()
    p.feed(html_text or '')
    p.close()
    return ''.join(p.buf), p.dropped


def page_paths(outdir: str, safe_name: str, docid: str | None = None):
    """页面/图片/拼版的落盘路径。多文档项目按 docid 前 8 位隔离（标准 v1.6 §四·C 验收 5）。"""
    sub = (docid or '')[:8]
    if sub:
        return (os.path.join(outdir, 'pages', sub, safe_name),
                os.path.join(outdir, 'images', sub, safe_name),
                os.path.join(outdir, 'composed', sub, safe_name + '.png'))
    return (os.path.join(outdir, 'pages', safe_name),
            os.path.join(outdir, 'images', safe_name),
            os.path.join(outdir, 'composed', safe_name + '.png'))


# ---------------------------------------------------------------- 图片落地
def save_image(blob: bytes, dst_noext: str) -> str:
    """SVG 里若内嵌 base64 PNG 就抽出来（矢量外壳对阅读无用），否则原样落盘。"""
    head = blob[:400].lstrip().lstrip(b'\xef\xbb\xbf').lstrip()
    if head.startswith(b'<?xml') or head.startswith(b'<svg') or b'<svg' in head:
        svg = blob.decode('utf-8', 'ignore')
        m = re.search(r'<image[^>]*?href="data:image/(\w+);base64,([^"]+)"', svg)
        if m:
            ext = 'png' if m.group(1).lower() in ('png', 'jpeg', 'jpg') else m.group(1)
            path = f'{dst_noext}.{ext}'
            open(path, 'wb').write(base64.b64decode(m.group(2)))
            return path
        path = f'{dst_noext}.svg'
        open(path, 'wb').write(blob)
        return path
    path = f'{dst_noext}.png'
    open(path, 'wb').write(blob)
    return path


def compose(page_data: dict, img_dir: str, out_png: str):
    """把碎片图按坐标拼成一整页（Axure 把一个页面拆成多张图时用）。"""
    try:
        from PIL import Image
    except Exception:
        return None
    items = page_images(page_data)
    if not items:
        return None
    mx = my = 0
    for x, y, w, h, _ in items:
        mx = max(mx, x + (w or 0))
        my = max(my, y + (h or 0))
    if mx <= 0 or my <= 0:
        return None
    canvas = Image.new('RGB', (int(mx) + 4, int(my) + 4), (255, 255, 255))
    for x, y, w, h, rel in items:
        base = os.path.splitext(os.path.basename(rel))[0]
        cand = [os.path.join(img_dir, base + ext) for ext in ('.png', '.svg', '.jpg', '.jpeg')]
        p = next((c for c in cand if os.path.exists(c)), None)
        if not p or p.endswith('.svg'):
            continue
        try:
            im = Image.open(p).convert('RGBA')
        except Exception:
            continue
        if w and h:
            im = im.resize((int(w), int(h)))
        canvas.paste(im, (int(x), int(y)), im)
    canvas.save(out_png)
    return out_png
