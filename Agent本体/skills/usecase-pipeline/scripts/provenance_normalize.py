# -*- coding: utf-8 -*-
"""provenance_normalize.py — 判断依据源块规范化（A 方案 v1 2026-12-16）

把每条 TC「判断依据」里的 `（源：…）` 规范成固定语法：
  （源：需求 v4 §3.2；答疑 Q10；交互稿 §2；理解说明 v15 §15.11；域标准 §5.4；拍板 S9；变更 CHG-09）
- 只改源块，不改判断依据正文；不改理解说明版本号（旧版由 provenance_check 报 stale）。
- 默认 dry-run；--write 才写盘，自动备份 .bak_provenance_<时间戳>。

用法：
  python provenance_normalize.py --book <成册.md> [--write] [--json]
  python provenance_normalize.py --selftest
"""
import argparse
import io
import json
import os
import re
import shutil
import stat
import sys
import tempfile
import time

TC_HEAD = re.compile(
    r"(?m)^####\s+(?:~~)?(TC-[A-Za-z0-9-]+)(?:~~)?\s+(.*?)\s*（(P[0-3])）(?:~~)?(?:\s*(?:〔[^〕]*〕|【[^】]*】))*\s*$"
)
BASIS_LINE = re.compile(r"(?m)^\|\s*判断依据\s*\|\s*(.*?)\s*\|\s*$")
PRE_LINE = re.compile(r"(?m)^\|\s*依据\s*\|\s*(.*?)\s*\|\s*$")
SRC_BLOCK = re.compile(r"（源[:：]([^）]*)）")
SRC_BLOCK_HALF = re.compile(r"\(源[:：]([^)]*)\)")
REQ = re.compile(r"(?:需求\s*v4|v4\s*需求)\s*(?:§\s*)?([一二三四五六七八九十百零〇\d][^\s；;]*)")
UND = re.compile(r"理解说明\s*v?(\d+)\s*(?:§\s*)?([一二三四五六七八九十百零〇\d][^\s；;]*)")
QA = re.compile(r"(?:答疑\s*)?Q(\d{1,2})\b")
PROTO = re.compile(r"交互稿\s*§?\s*([一二三四五六七八九十百零〇\d][^\s；;]*)")
DOMAIN = re.compile(r"域标准\s*§?\s*(\d+(?:\.\d+)*)")
DECISION = re.compile(r"拍板\s*(#?\d+|[STR]\d+)")
CHANGE = re.compile(r"CHG-(\d+)")
CHANGE2 = re.compile(r"需求变更\s*([A-Z]\d+(?:·[0-9-]+)?)")
WCODE = re.compile(r"^(?:变更\s*)?[A-Z]\d+(?:·[0-9-]+)?$")
UND_ANY = re.compile(r"^理解说明.*$")
REQ_OTHER = re.compile(r"[^\s；;]+需求")
STANDARD = re.compile(r"([一-龥A-Za-z0-9_]+(?:标准|规范)(?:_v[\d.]+)?)\s*(§[^\s；;]+)")
GENERAL_STD = re.compile(r"通用规范|通用_[^；;]+规范|《[^》]+》|规范\s*§")
ORDER = {"req": 0, "qa": 1, "proto": 2, "understanding": 3, "domain": 4, "decision": 5, "change": 6, "other": 9}


def bom_enc(p):
    """按 BOM 判定编码：有 UTF-8 BOM 用 utf-8-sig（写回时保留 BOM），否则 utf-8。"""
    with io.open(p, "rb") as f:
        return "utf-8-sig" if f.read(3) == b"\xef\xbb\xbf" else "utf-8"


def read(p):
    """读正本册：保留原始换行（newline=""）；非法字节抛 ValueError，不静默替换成 U+FFFD。"""
    try:
        return io.open(p, "r", encoding=bom_enc(p), errors="strict", newline="").read()
    except UnicodeDecodeError as e:
        raise ValueError("编码异常：%s（%s）" % (p, e))


def write_atomic(path, data, enc):
    """同目录 .<name>.tmp 写好再 os.replace，避免原地截断；newline="" 保证换行原样。"""
    tmp = os.path.join(os.path.dirname(os.path.abspath(path)), "." + os.path.basename(path) + ".tmp")
    try:
        with io.open(tmp, "w", encoding=enc, errors="strict", newline="") as f:
            f.write(data)
        os.replace(tmp, path)
    except OSError:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


def pref(prefix, s):
    s = s.strip()
    return s if s.startswith(prefix) else prefix + s


def canon_token(s, vmap=None):
    """规范化单个来源 token；`#L…` 锚点原样保留（不参与归一，也不剥掉）。"""
    s = s.strip()
    anchor = re.search(r"#L\d+", s)
    if anchor:
        s = s[:anchor.start()] + s[anchor.end():]
    kind, text = _canon_token(s, vmap)
    return kind, (text + anchor.group(0)) if anchor else text


def _canon_token(s, vmap=None):
    s = s.strip()
    if "理解说明" in s:
        m = re.search(r"理解说明\s*(v?\d+)?\s*(.*)$", s)
        ver = (m.group(1) or "") if m else ""
        rest = (m.group(2) or "").strip() if m else ""
        if vmap and ver:
            vnum = ver.lstrip("v")
            sm = re.match(r"§?([#]?\d+(?:\.\d+)*|[一二三四五六七八九十]+(?:\.\d+)*|拍板)", rest)
            sec = sm.group(1) if sm else ""
            new = (vmap.get(vnum) or {}).get(sec)
            if new and "§" in str(new):        # 值必须带 §：否则 "15.13" 会被切成 v15 + 残尾 ".13"，静默伪造出 §.13
                nm = re.search(r"v?(\d+)\s*§?\s*(.*)$", str(new))
                if nm:
                    ver = "v" + nm.group(1)
                    rest = "§" + nm.group(2) + (rest[sm.end():] if sm else "")
        return "understanding", "理解说明 " + ((ver + " ") if ver else "") + rest
    m = REQ.search(s)
    if m:
        return "req", "需求 v4 §" + m.group(1)
    m = QA.search(s)
    if m:
        qs = re.findall(r"Q(\d{1,2})", s)
        return "qa", "答疑 " + "、".join("Q" + q for q in dict.fromkeys(qs))
    m = PROTO.search(s)
    if m:
        return "proto", "交互稿 §" + m.group(1)
    m = DOMAIN.search(s)
    if m:
        return "domain", "域标准 §" + m.group(1)
    m = DECISION.search(s)
    if m:
        return "decision", "拍板 " + m.group(1)
    m = CHANGE.search(s)
    if m:
        return "change", "变更 CHG-" + m.group(1)
    m = CHANGE2.search(s)
    if m:
        return "change", "变更 " + m.group(1)
    if WCODE.search(s):
        return "change", pref("变更 ", s)
    m = STANDARD.search(s)
    if m:
        return "domain", "域标准 " + m.group(1) + " " + m.group(2)
    if GENERAL_STD.search(s):
        return "domain", pref("域标准 ", s)
    if UND_ANY.search(s):
        return "understanding", pref("理解说明 ", s)
    m = REQ_OTHER.search(s)
    if m and not REQ.search(s) and s.strip().startswith("需求"):
        return "req", pref("需求 ", s)
    if "拍板" in s or "用户确认" in s:
        return "decision", "拍板 " + s.strip()
    return "other", s


def canonize(basis, vmap=None):
    blocks = SRC_BLOCK.findall(basis) + SRC_BLOCK_HALF.findall(basis)
    if not blocks:
        return basis, False
    content = "；".join(blocks)
    tokens = []
    for part in re.split(r"[；;/]", content):
        part = part.strip()
        if not part:
            continue
        kind, text = canon_token(part, vmap)
        tokens.append((kind, text))
    # 去重 + 排序
    seen = set()
    uniq = []
    for k, t in tokens:
        if t in seen:
            continue
        seen.add(t)
        uniq.append((k, t))
    uniq.sort(key=lambda x: (ORDER.get(x[0], 9), x[1]))
    canonical = "（源：" + "；".join(t for _k, t in uniq) + "）"
    # 去掉原源块，保留正文
    body = basis
    for b in SRC_BLOCK.findall(basis):
        body = body.replace("（源：" + b + "）", "")
    for b in SRC_BLOCK_HALF.findall(basis):
        body = body.replace("(源：" + b + ")", "")
    body = body.strip().rstrip("；;，,。").strip()
    changed = (body + canonical) != basis
    return (body + canonical) if body else canonical, changed


def global_v2(text, vmap):
    """把残留的“理解说明v2 §x”整段改成 v15 映射；只处理 v2 源片段，不碰 v4/其他来源。

    只应在“判断依据”单元格文本上调用；tail 排除换行与表格竖线，避免吞到相邻行。
    映射未命中时原样返回且 changed=False（不伪造版本号）。
    """
    if not vmap or "理解说明" not in text:
        return text, False
    pat = re.compile(r"理解说明\s*v2([^；;）|\n]*)")
    hit = [0]

    def repl(m):
        tail = m.group(1)
        done = [0]

        def srepl(sm):
            key = sm.group(1)
            new = (vmap.get("2") or {}).get(key)
            if not new:
                return sm.group(0)
            new = str(new).replace("v15 §", "").replace("v15", "").strip()
            done[0] += 1
            return "§" + new

        new_tail = re.sub(r"§\s*([#]?\d+(?:\.\d+)*|[一二三四五六七八九十]+(?:\.\d+)*)", srepl, tail)
        if not done[0]:
            return m.group(0)
        hit[0] += done[0]
        return "理解说明 v15" + new_tail

    return pat.sub(repl, text), hit[0] > 0


def normalize_text(text, vmap=None):
    out = []
    last = 0
    changed = 0
    for m in TC_HEAD.finditer(text):
        out.append(text[last:m.start()])
        block_end = TC_HEAD.search(text, m.end())
        end = block_end.start() if block_end else len(text)
        block = text[m.start():end]
        bm = BASIS_LINE.search(block)
        if bm:
            new_val, changed_flag = canonize(bm.group(1), vmap)
            # 只对「判断依据」这一格的文本做 v2→v15 迁移，绝不全文替换
            new_val, g_flag = global_v2(new_val, vmap)
            if changed_flag or g_flag:
                block = block[:bm.start(1)] + new_val + block[bm.end(1):]
                changed += 1
        out.append(block)
        last = end
    out.append(text[last:])
    result = "".join(out)
    # PRE 行（| 依据 | ... |）也统一源块，保证全文件版本一致
    lines = result.splitlines(keepends=True)
    for i, line in enumerate(lines):
        pm = PRE_LINE.match(line.rstrip("\n"))
        if not pm:
            continue
        new_val, flag = canonize(pm.group(1), vmap)
        if flag:
            nl = "\n" if line.endswith("\n") else ""
            lines[i] = line[:pm.start(1)] + new_val + line[pm.end(1):].rstrip("\n") + nl
            changed += 1
    return "".join(lines), changed


def selftest():
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "book.md")
        io.open(p, "w", encoding="utf-8", newline="\n").write("""# T

#### TC-A-01 标题（P0）

| 列 | 内容 |
| --- | --- |
| 判断依据 | 规则说明（源：v4 需求 3.2 / Q10 / 理解说明v2 §3.2） |
| 测试方法 | 场景法 |
""")
        text = read(p)
        new, changed = normalize_text(text, {"2": {"3.2": "v15 §15.13"}})
        assert changed == 1, changed
        assert "（源：需求 v4 §3.2；答疑 Q10；理解说明 v15 §15.13）" in new, new
        print("[SELFTEST] OK changed=%d" % changed)
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--map", help="版本映射 JSON：{\"confirmed\":true,\"map\":{\"2\":{\"3.2\":\"v15 §15.13\"}}}")
    ap.add_argument("--allow-unconfirmed", action="store_true", help="允许未确认映射（仅测试）")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.book or not os.path.isfile(a.book):
        ap.error("--book 必填")
    try:
        text = read(a.book)
    except ValueError as e:
        print("[FAIL] %s" % e)
        return 1
    vmap = None
    if a.map:
        try:
            d = json.load(io.open(a.map, encoding="utf-8-sig"))
        except (ValueError, OSError) as e:
            print("[FAIL] --map 不可解析：%s（%s）" % (a.map, e))
            return 1
        if not isinstance(d, dict):
            print("[FAIL] --map 顶层必须是 JSON 对象")
            return 1
        if not d.get("confirmed") and not a.allow_unconfirmed:
            print("[ERROR] 映射文件未确认（confirmed=false）；确认后再 --write，或测试加 --allow-unconfirmed")
            return 2
        vmap = d.get("map") or {}
    new, changed = normalize_text(text, vmap)
    if a.write and changed:
        bak = a.book + ".bak_provenance_" + time.strftime("%Y%m%d_%H%M%S_") + "%03d" % (int(time.time() * 1000) % 1000)
        enc = bom_enc(a.book)
        try:
            shutil.copy2(a.book, bak)          # 备份原始字节（含 BOM / CRLF）
            write_atomic(a.book, new, enc)     # 原子改写，保 BOM 与换行
        except OSError as e:
            if os.path.exists(bak):            # 写失败不留孤儿备份（copy2 会带只读属性，先解锁）
                try:
                    os.chmod(bak, stat.S_IWRITE)
                    os.remove(bak)
                except OSError:
                    pass
            print("[FAIL] 写盘失败：%s（%s）" % (a.book, e))
            return 1
        print("[OK] 已写盘：%s（变更 %d 条；备份 %s）" % (a.book, changed, bak))
    else:
        print("[DRY] 将变更 %d 条（--write 才写盘）" % changed)
    if a.json:
        print(json.dumps({"book": a.book, "changed": changed, "write": a.write}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
