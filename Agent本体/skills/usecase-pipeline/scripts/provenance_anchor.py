# -*- coding: utf-8 -*-
"""provenance_anchor.py — 出处精确到段落/行号（P2 v1 2026-12-16）

把判断依据里的 `需求 v4 §3.2` / `理解说明 v15 §15.16` / `答疑 Q10` / `交互稿 §2`
解析到源文档的真实行号，写成 `§3.2#L239` / `Q10#L439`；默认 dry-run，--write 才写盘并备份。
--check 只校验：引用的章节/答疑在源文档中是否存在，缺失=硬性。

用法：
  python provenance_anchor.py --book <成册.md> --requirement <v4.md> --understanding <理解说明.md> \
      [--interaction <交互稿.md>] [--domain <域标准.md>] [--write] [--check] [--json]
  python provenance_anchor.py --selftest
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
SRC_BLOCK = re.compile(r"（源[:：]([^）]*)）")
SRC_BLOCK_HALF = re.compile(r"\(源[:：]([^)]*)\)")
SEC = re.compile(r"§\s*(\d+(?:\.\d+)*)")
Q = re.compile(r"\bQ(\d{1,2})\b")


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


CN = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10}


def build_anchors(path):
    """返回 {section: line, Qn: line}；section 取标题号，Qn 取表格行首；支持中文序号。

    未提供源文档 → None（表示“未提供”，调用方跳过，不算 missing）。
    """
    anchors = {}
    if not path or not os.path.isfile(path):
        return None
    for i, line in enumerate(read(path).splitlines(), 1):
        m = re.match(r"^#{1,6}\s*(?:§\s*)?(\d+(?:\.\d+)*)\b", line)
        if m:
            anchors.setdefault(m.group(1), i)
        m = re.match(r"^#{1,6}\s*([一二三四五六七八九十]+)、", line)
        if m:
            anchors.setdefault(str(CN.get(m.group(1)[0], 0)), i)
        m = re.match(r"^\|\s*Q(\d{1,2})\s*\|", line)
        if m:
            anchors.setdefault("Q" + m.group(1), i)
    return anchors


def resolve_token(tok, anchors_req, anchors_und, anchors_proto=None, anchors_domain=None, cur_ver=""):
    """返回 (new_token, missing_section or None, stale or None)。

    stale 取值：None / "stale_version"（理解说明版本非当前）/ "stale_anchor"（#L 行号已漂移）。
    anchors_* 为 None 表示该源文档未提供 → 跳过，不算 missing。
    """
    s = tok.strip()
    if "#L" in s:
        # 已带锚点：去掉锚点重算，漂移则就地更正并报 stale_anchor
        base = re.sub(r"#L\d+", "", s)
        new, miss, st = resolve_token(base, anchors_req, anchors_und, anchors_proto, anchors_domain, cur_ver)
        old = re.search(r"#L(\d+)", s).group(1)
        m_new = re.search(r"#L(\d+)", new)
        if miss or st or not m_new or m_new.group(1) == old:
            return s, miss, st
        return new, None, "stale_anchor"
    if "理解说明" in s:
        if anchors_und is None:
            return s, None, None
        m = SEC.search(s)
        if not m:
            return s, None, None
        sec = m.group(1)
        vm = re.search(r"理解说明\s*v?(\d+)", s)
        ver = vm.group(1) if vm else ""
        if cur_ver and ver and ver != cur_ver:
            return s, None, "stale_version"
        line = anchors_und.get(sec)
        if not line and "." not in sec:
            for k, v in anchors_und.items():
                if k.startswith(sec + "."):
                    line = v
                    break
        if not line:
            return s, sec, None
        return s + "#L%d" % line, None, None
    if "答疑" in s or re.search(r"\bQ\d", s):
        if anchors_und is None:
            return s, None, None
        m = Q.search(s)
        if not m:
            return s, None, None
        q = "Q" + m.group(1)
        line = anchors_und.get(q)
        if not line:
            return s, q, None
        return s + "#L%d" % line, None, None
    if "交互稿" in s:
        if not anchors_proto:
            return s, None, None
        m = SEC.search(s)
        if not m:
            return s, None, None
        sec = m.group(1)
        line = anchors_proto.get(sec)
        if not line:
            return s, sec, None
        return s + "#L%d" % line, None, None
    if "域标准" in s or "标准" in s or "规范" in s or "红线" in s:
        if not anchors_domain:
            return s, None, None
        m = SEC.search(s)
        if not m:
            return s, None, None
        sec = m.group(1)
        line = anchors_domain.get(sec)
        if not line:
            return s, sec, None
        return s + "#L%d" % line, None, None
    if "需求" in s:
        if anchors_req is None:
            return s, None, None
        m = SEC.search(s)
        if not m:
            return s, None, None
        sec = m.group(1)
        line = anchors_req.get(sec)
        if not line and "." not in sec:
            for k, v in anchors_req.items():
                if k.startswith(sec + "."):
                    line = v
                    break
        if not line:
            return s, sec, None
        return s + "#L%d" % line, None, None
    return s, None, None


def process(text, anchors_req, anchors_und, anchors_proto=None, anchors_domain=None, write=False, cur_ver=""):
    missing, stale, changed = [], [], 0
    out = []
    last = 0
    for m in TC_HEAD.finditer(text):
        out.append(text[last:m.start()])
        block_end = TC_HEAD.search(text, m.end())
        end = block_end.start() if block_end else len(text)
        block = text[m.start():end]
        bm = BASIS_LINE.search(block)
        if bm:
            basis = bm.group(1)
            blocks = SRC_BLOCK.findall(basis) + SRC_BLOCK_HALF.findall(basis)
            new_basis = basis
            for b in blocks:
                parts = re.split(r"([；;])", b)
                new_parts = []
                for part in parts:
                    if part in ("；", ";"):
                        new_parts.append(part)
                        continue
                    new, miss, st = resolve_token(part, anchors_req, anchors_und, anchors_proto, anchors_domain, cur_ver)
                    if miss:
                        missing.append({"tc": m.group(1), "section": miss, "source": part.strip()[:120]})
                    if st:
                        stale.append({"tc": m.group(1), "source": part.strip()[:120], "kind": st})
                    new_parts.append(new)
                new_b = "".join(new_parts)
                new_basis = new_basis.replace("（源：" + b + "）", "（源：" + new_b + "）")
                new_basis = new_basis.replace("(源：" + b + ")", "(源：" + new_b + ")")
            if new_basis != basis:
                block = block[:bm.start(1)] + new_basis + block[bm.end(1):]
                changed += 1
        out.append(block)
        last = end
    out.append(text[last:])
    return "".join(out), changed, missing, stale


def selftest():
    with tempfile.TemporaryDirectory() as td:
        req = os.path.join(td, "req.md")
        und = os.path.join(td, "und.md")
        book = os.path.join(td, "book.md")
        io.open(req, "w", encoding="utf-8", newline="\n").write("# R\n\n### 3.2 字段\n\n内容\n")
        io.open(und, "w", encoding="utf-8", newline="\n").write("# U\n\n### 15.16 箱数\n\n| Q10 | 导入 |\n| --- | --- |\n")
        io.open(book, "w", encoding="utf-8", newline="\n").write("""# T

#### TC-A-01 标题（P0）

| 列 | 内容 |
| --- | --- |
| 判断依据 | 规则（源：需求 v4 §3.2；答疑 Q10；理解说明 v15 §15.16） |
| 测试方法 | 场景法 |
""")
        text = read(book)
        new, changed, missing, stale = process(text, build_anchors(req), build_anchors(und))
        assert changed == 1, changed
        assert "§3.2#L3" in new and "Q10#L5" in new and "§15.16#L3" in new, new
        print("[SELFTEST] OK changed=%d missing=%d stale=%d" % (changed, len(missing), len(stale)))
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book")
    ap.add_argument("--requirement")
    ap.add_argument("--understanding")
    ap.add_argument("--interaction")
    ap.add_argument("--domain")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--check", action="store_true")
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
    cur_ver = ""
    if a.understanding and os.path.isfile(a.understanding):
        um = re.search(r"当前版本：\s*v(\d+)", read(a.understanding))
        cur_ver = um.group(1) if um else ""
    new, changed, missing, stale = process(
        text, build_anchors(a.requirement), build_anchors(a.understanding),
        build_anchors(a.interaction), build_anchors(a.domain), cur_ver=cur_ver)
    result = {"book": a.book, "changed": changed, "missing": missing, "stale": stale, "write": a.write}
    if a.check and missing:
        print("[FAIL] 源文档中找不到 %d 个章节/答疑锚点" % len(missing))
        for x in missing[:20]:
            print("  %s %s ← %s" % (x["tc"], x["section"], x["source"]))
        return 1
    if stale:
        print("[WARN] %d 个出处锚点失效（stale，警告级，不阻断）" % len(stale))
        for x in stale[:20]:
            print("  %s [%s] ← %s" % (x["tc"], x.get("kind", "stale"), x["source"]))
    if a.write and changed:
        bak = a.book + ".bak_anchor_" + time.strftime("%Y%m%d_%H%M%S_") + "%03d" % (int(time.time() * 1000) % 1000)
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
        print("[DRY] 将变更 %d 条，缺失锚点 %d，旧版本 %d（--write 才写盘；--check 缺失即红）" % (changed, len(missing), len(stale)))
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
