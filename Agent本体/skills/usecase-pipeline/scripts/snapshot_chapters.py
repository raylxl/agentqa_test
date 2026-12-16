# -*- coding: utf-8 -*-
"""snapshot_chapters.py — 质疑源快照冻结（零风险档 v1 2026-12-16）

目的：A/B 只读同一份快照，修复代理改活源；避免“修 A 撞 B/行号漂移”。
快照内容：sA~sL 分章 + _BRIEF.md + _治理.json + _footer.md + _assemble.py。
清单：SNAPSHOT_MANIFEST.json（sha256/字节/TC 数/时间）。

用法：
  python snapshot_chapters.py --chapter-dir <分章目录> --out <快照目录> [--force] [--json]
  python snapshot_chapters.py --check <快照目录> [--json]
  python snapshot_chapters.py --selftest
"""
import argparse
import glob
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
import time


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def tc_count(path):
    try:
        text = io.open(path, encoding="utf-8-sig", errors="replace").read()
    except Exception:
        return 0
    import re
    return len(re.findall(r"(?m)^####\s+TC-", text))


def source_files(chapter_dir):
    names = [os.path.basename(p) for p in sorted(glob.glob(os.path.join(chapter_dir, "*.md")))
             if not os.path.basename(p).startswith("_")]
    # 不复制 _assemble.py：其 BASE/OUT 指向活源，复制进快照会被 precheck 误执行并写活成册
    for n in ("_BRIEF.md", "_治理.json", "_footer.md", "_PRE.md", "_导言.md"):
        p = os.path.join(chapter_dir, n)
        if os.path.isfile(p):
            names.append(n)
    return names


def build_manifest(chapter_dir, out_dir, book=None):
    os.makedirs(out_dir, exist_ok=True)
    files = []
    total = 0
    for n in source_files(chapter_dir):
        src = os.path.join(chapter_dir, n)
        dst = os.path.join(out_dir, n)
        shutil.copy2(src, dst)
        files.append({"name": n, "sha256": sha256(dst), "bytes": os.path.getsize(dst)})
        if n.endswith(".md") and not n.startswith("_"):
            total += tc_count(dst)
    book_info = None
    chapter_total = total
    if book and os.path.isfile(book):
        bdst = os.path.join(out_dir, os.path.basename(book))
        shutil.copy2(book, bdst)
        book_info = {"name": os.path.basename(book), "sha256": sha256(bdst), "bytes": os.path.getsize(bdst), "tc_count": tc_count(bdst)}
        total = book_info["tc_count"]
        files.append({"name": book_info["name"], "sha256": book_info["sha256"], "bytes": book_info["bytes"]})
    return {
        "schema_version": "1.0",
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "source_dir": os.path.abspath(chapter_dir),
        "snapshot_dir": os.path.abspath(out_dir),
        "book": book_info,
        "tc_count": total,
        "chapter_tc_count": chapter_total,
        "files": files,
    }


def check_manifest(snapshot_dir, live_book=None):
    manifest_path = os.path.join(snapshot_dir, "SNAPSHOT_MANIFEST.json")
    if not os.path.isfile(manifest_path):
        return {"ok": False, "errors": ["缺少 SNAPSHOT_MANIFEST.json"], "manifest": None}
    manifest = json.load(io.open(manifest_path, encoding="utf-8-sig"))
    errors = []
    for item in manifest.get("files", []):
        p = os.path.join(snapshot_dir, item["name"])
        if not os.path.isfile(p):
            errors.append("缺文件：%s" % item["name"])
            continue
        if sha256(p) != item["sha256"]:
            errors.append("哈希不一致：%s" % item["name"])
    bk = manifest.get("book") or {}
    if bk.get("name"):
        p = os.path.join(snapshot_dir, bk["name"])
        if not os.path.isfile(p):
            errors.append("缺成册：%s" % bk["name"])
        elif sha256(p) != bk.get("sha256"):
            errors.append("成册哈希不一致：%s" % bk["name"])
    # 分章 TC 和必须等于成册 TC：不等说明分章与成册不同源，A/B 读的不是同一份内容
    ch_tc, bk_tc = manifest.get("chapter_tc_count"), bk.get("tc_count")
    if ch_tc is not None and bk_tc is not None and ch_tc != bk_tc:
        errors.append("分章 TC 和 %s != 成册 TC %s（分章与成册不同源，重新组装/快照）" % (ch_tc, bk_tc))
    if live_book:
        if not os.path.isfile(live_book):
            errors.append("活源成册不存在：%s" % live_book)
        elif bk.get("sha256") and sha256(live_book) != bk["sha256"]:
            errors.append("活源成册与快照 sha256 不一致（快照已漂移，作废该轮 A/B，重新快照）：%s" % live_book)
    return {"ok": not errors, "errors": errors, "manifest": manifest}


def selftest():
    with tempfile.TemporaryDirectory() as td:
        src = os.path.join(td, "src")
        out = os.path.join(td, "snap")
        os.makedirs(src)
        io.open(os.path.join(src, "sH_测试.md"), "w", encoding="utf-8", newline="\n").write(
            "#### TC-X-01 测试（P0）\n\n| 列 | 内容 |\n| --- | --- |\n"
        )
        io.open(os.path.join(src, "_BRIEF.md"), "w", encoding="utf-8", newline="\n").write("# brief\n")
        io.open(os.path.join(src, "_治理.json"), "w", encoding="utf-8", newline="\n").write("{}\n")
        m = build_manifest(src, out)
        io.open(os.path.join(out, "SNAPSHOT_MANIFEST.json"), "w", encoding="utf-8", newline="\n").write(
            json.dumps(m, ensure_ascii=False, indent=1) + "\n"
        )
        r = check_manifest(out)
        assert r["ok"], r
        assert m["tc_count"] == 1, m["tc_count"]
        assert m["chapter_tc_count"] == 1, m["chapter_tc_count"]
        # 分章 TC 和 != 成册 TC 必须红
        book = os.path.join(td, "成册.md")
        io.open(book, "w", encoding="utf-8", newline="\n").write(
            "#### TC-Y-01 甲（P0）\n\n#### TC-Y-02 乙（P1）\n"
        )
        out2 = os.path.join(td, "snap2")
        m2 = build_manifest(src, out2, book)
        io.open(os.path.join(out2, "SNAPSHOT_MANIFEST.json"), "w", encoding="utf-8", newline="\n").write(
            json.dumps(m2, ensure_ascii=False, indent=1) + "\n"
        )
        assert (m2["chapter_tc_count"], m2["tc_count"]) == (1, 2), m2
        r = check_manifest(out2)
        assert not r["ok"] and any("分章 TC 和" in e for e in r["errors"]), r
        # 篡改后必须红
        io.open(os.path.join(out, "sH_测试.md"), "a", encoding="utf-8", newline="\n").write("x\n")
        r = check_manifest(out)
        assert not r["ok"], r
        print("[SELFTEST] OK snapshot manifest/check")
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--chapter-dir")
    ap.add_argument("--out")
    ap.add_argument("--book")
    ap.add_argument("--check")
    ap.add_argument("--live-book", help="活源成册；与快照 book sha 对比，漂移即红")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if a.check:
        r = check_manifest(a.check, a.live_book)
        if a.json:
            print(json.dumps(r, ensure_ascii=False, indent=1))
        else:
            print("[OK] 快照校验通过：%s（%d 文件）" % (a.check, len((r.get("manifest") or {}).get("files", []))) if r["ok"] else "[FAIL] 快照校验失败：%s" % "; ".join(r["errors"]))
        return 0 if r["ok"] else 1
    if not a.chapter_dir or not a.out:
        ap.error("--chapter-dir/--out 必填（或使用 --check/--selftest）")
    if not os.path.isdir(a.chapter_dir):
        print("[ERROR] 分章目录不存在：%s" % a.chapter_dir)
        return 2
    if os.path.exists(a.out) and not a.force:
        print("[ERROR] 快照目录已存在：%s（加 --force 覆盖）" % a.out)
        return 2
    if os.path.exists(a.out) and a.force:
        out_abs, chap_abs = os.path.abspath(a.out), os.path.abspath(a.chapter_dir)
        # 护栏：--out 是分章目录、其祖先或子目录时 rmtree 会删活源/自我递归
        if out_abs == chap_abs or chap_abs.startswith(out_abs + os.sep) or out_abs.startswith(chap_abs + os.sep):
            print("[ERROR] --out 不能是分章目录、其祖先或子目录：%s（拒绝删除）" % a.out)
            return 2
        shutil.rmtree(a.out)
    os.makedirs(a.out, exist_ok=True)
    manifest = build_manifest(a.chapter_dir, a.out, a.book)
    io.open(os.path.join(a.out, "SNAPSHOT_MANIFEST.json"), "w", encoding="utf-8", newline="\n").write(
        json.dumps(manifest, ensure_ascii=False, indent=1) + "\n"
    )
    if a.json:
        print(json.dumps(manifest, ensure_ascii=False, indent=1))
    else:
        print("[OK] 快照：%s" % a.out)
        print("     TC=%d 文件=%d" % (manifest["tc_count"], len(manifest["files"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
