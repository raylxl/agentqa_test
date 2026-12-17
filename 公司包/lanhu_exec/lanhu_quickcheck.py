# -*- coding: utf-8 -*-
"""lanhu_quickcheck.py — 蓝湖零差异快路径比对器（v1 2026-12-15）

配合 lanhu_quickcheck.js 使用：快检只取文本叶子与图片集（轻量、无截图、无组装），
本脚本把它与**上次采集缓存**（collect_cache/<菜单>/<时间戳>/leaves_text.txt，忠实闸源）
和**结构化清单**（out/manifests/<文档>.json 的 realImgs/sections）比对：

  ZERO_DIFF（退出码 0）：文本归一化后完全一致，图片数/章节数与清单一致，且**图片 md5 集合一致**
      （2026-12-17 加固：原版只比图片数，同数换图会漏判；清单须带 imageMd5，旧清单无该字段→降级）
      → 本次重采可走快路径：只登记"确认+改名/文档头更新"，不深采、不跑四闸门；
        仍需出《差异报告》（req_diff_report.py）留"零差异"证据。
  ZERO_DIFF_TEXT（退出码 0，降级不可免深采）：文本零差异，但缺清单或图片 md5 无法核对。
  DIFF（退出码 1）：文本有差异，或图片数/章节数/md5 与清单不一致
      → 交深采（collect_lanhu_req.js 全流程 + 四道闸门）。
  ERROR（退出码 2）：输入缺失（无快检 meta / 无采集缓存）→ 按深采处理。

用法：
  # ① 先跑快检（池化租实例）：
  bash ../jt_exec/pool_run.sh lanhu_quickcheck.js --menu "<树内菜单名>"
  # ② 再比对（--live-meta 省略时取 out/quickcheck/<菜单>/ 最新一份）：
  python -X utf8 lanhu_quickcheck.py --menu "<树内菜单名>" [--live-meta <meta.json>] \
      [--cache-root out/collect_cache] [--manifest out/manifests/<文档>.json] [--json]
  python -X utf8 lanhu_quickcheck.py --selftest

边界：
  - 只比"是否与上次一致"，**不证明需求正确**；零差异也须人工确认改名/文档头后登记。
  - 文本归一化：sourceLines 形如 `top|left|span|||正文`，取 `|||` 后正文、去空白；
    不改写、不相似度兜底（零差异=归一化后完全一致）。
  - 清单缺失时只做文本比对，结论降级为 ZERO_DIFF_TEXT（退出码 0，但注明图片/章节未核对）。
"""
import argparse
import hashlib
import json
import re
import sys
import tempfile
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = Path(__file__).resolve().parent
DEFAULT_CACHE_ROOT = HERE / "out" / "collect_cache"
DEFAULT_QC_ROOT = HERE / "out" / "quickcheck"
DEFAULT_MANIFEST_ROOT = HERE / "out" / "manifests"


def safe_menu(menu: str) -> str:
    return re.sub(r'[\\/:*?"<>|]', "_", menu or "menu")[:40]


def read_text(p: Path) -> str:
    return p.read_text(encoding="utf-8-sig", errors="replace")


def source_lines_text(raw: str) -> str:
    """sourceLines 文本 → 纯正文（取 ||| 后；去空白；空行丢弃）"""
    out = []
    for ln in raw.splitlines():
        s = ln.strip()
        if not s:
            continue
        if "|||" in s:
            s = s.split("|||", 1)[1]
        s = re.sub(r"\s+", "", s)
        if s:
            out.append(s)
    return "\n".join(out)


def sha256(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def latest_dir(root: Path, menu: str):
    """取某菜单最新时间戳目录（目录名按字典序=时间序）"""
    base = root / safe_menu(menu)
    if not base.is_dir():
        return None
    subs = sorted([d for d in base.iterdir() if d.is_dir()])
    return subs[-1] if subs else None


def find_manifest(menu: str, manifest_root: Path):
    """按 menu 字段在清单目录里找对应清单（找不到返回 None）"""
    if not manifest_root.is_dir():
        return None
    for f in sorted(manifest_root.glob("*.json")):
        try:
            d = json.loads(read_text(f))
        except Exception:
            continue
        if (d.get("menu") or "").strip() == (menu or "").strip():
            return f, d
    return None


def compare(menu: str, live_meta_path=None, cache_root=DEFAULT_CACHE_ROOT,
            manifest_path=None, qc_root=DEFAULT_QC_ROOT):
    """→ dict（verdict/text/img/sections 明细）；异常抛 ValueError"""
    # 快检 meta
    if live_meta_path:
        mp = Path(live_meta_path)
        if not mp.is_file():
            raise ValueError("快检 meta 不存在：%s" % mp)
    else:
        d = latest_dir(Path(qc_root), menu)
        if d is None:
            raise ValueError("无快检产物：%s 下没有 %s 的目录（先跑 lanhu_quickcheck.js）" % (qc_root, safe_menu(menu)))
        mp = d / "meta.json"
        if not mp.is_file():
            raise ValueError("快检目录缺 meta.json：%s" % mp)
    meta = json.loads(read_text(mp))
    live_txt_path = Path(meta.get("outDir") or mp.parent) / "leaves_text.txt"
    if not live_txt_path.is_file():
        live_txt_path = mp.parent / "leaves_text.txt"
    if not live_txt_path.is_file():
        raise ValueError("快检目录缺 leaves_text.txt：%s" % mp.parent)

    # 采集缓存（上次深采的忠实闸源）
    cache_dir = latest_dir(Path(cache_root), menu)
    if cache_dir is None:
        raise ValueError("无采集缓存：%s 下没有 %s（上次深采未落缓存，按深采处理）" % (cache_root, safe_menu(menu)))
    cache_txt_path = cache_dir / "leaves_text.txt"
    if not cache_txt_path.is_file():
        raise ValueError("采集缓存缺 leaves_text.txt：%s" % cache_dir)

    live_txt = source_lines_text(read_text(live_txt_path))
    cache_txt = source_lines_text(read_text(cache_txt_path))
    text_equal = live_txt == cache_txt
    live_lines = live_txt.count("\n") + 1 if live_txt else 0
    cache_lines = cache_txt.count("\n") + 1 if cache_txt else 0

    # 清单（图片数/章节数基线）
    manifest = None
    if manifest_path:
        mf = Path(manifest_path)
        if not mf.is_file():
            raise ValueError("清单不存在：%s" % mf)
        manifest = json.loads(read_text(mf))
        manifest_src = str(mf)
    else:
        found = find_manifest(menu, DEFAULT_MANIFEST_ROOT)
        if found:
            manifest_src = str(found[0])
            manifest = found[1]
        else:
            manifest_src = None

    img_ok = sec_ok = None
    if manifest is not None:
        base_imgs = int(manifest.get("realImgs") or 0)
        base_secs = int(manifest.get("sections") or 0)
        img_ok = int(meta.get("imgCount") or 0) == base_imgs
        sec_ok = len(meta.get("headings") or []) == base_secs

    # 图片 md5 集合比对（2026-12-17 加固）：清单 imageMd5 与快检 meta.imgs(non-hidden).md5 排序后须相等；
    # 任一侧缺 md5（旧清单/图 URL 非内容寻址）→ None 降级，不得判 ZERO_DIFF
    base_md5 = manifest.get("imageMd5") if manifest is not None else None
    live_imgs = [i for i in (meta.get("imgs") or []) if not i.get("hidden")]
    live_md5 = sorted(str(i.get("md5") or "") for i in live_imgs)
    if (isinstance(base_md5, list) and len(base_md5) == len(live_imgs)
            and all(str(x or "") for x in base_md5) and all(live_md5)):
        md5_ok = sorted(str(x) for x in base_md5) == live_md5
    else:
        md5_ok = None

    if md5_ok is False:
        verdict = "DIFF"          # md5 明确不一致=有差异，不是降级
    elif text_equal and (img_ok is None or (img_ok and sec_ok)):
        verdict = "ZERO_DIFF" if (img_ok is not None and md5_ok is True) else "ZERO_DIFF_TEXT"
    else:
        verdict = "DIFF"

    return {
        "menu": menu,
        "verdict": verdict,
        "live_meta": str(mp),
        "cache_dir": str(cache_dir),
        "manifest": manifest_src,
        "text": {"equal": text_equal, "live_lines": live_lines, "cache_lines": cache_lines,
                 "live_sha256": sha256(live_txt), "cache_sha256": sha256(cache_txt)},
        "img": {"live": meta.get("imgCount"), "baseline": (manifest or {}).get("realImgs"),
                "equal": img_ok, "hidden_live": meta.get("hiddenImgs"),
                "hidden_baseline": (manifest or {}).get("hiddenImgs"),
                "md5_equal": md5_ok, "live_md5_count": len(live_md5)},
        "sections": {"live": len(meta.get("headings") or []), "baseline": (manifest or {}).get("sections"),
                     "equal": sec_ok},
    }


def render(res) -> str:
    L = []
    L.append("[lanhu_quickcheck] 菜单：%s" % res["menu"])
    L.append("  结论：%s" % res["verdict"])
    t = res["text"]
    L.append("  文本：%s（快检 %d 行 / 缓存 %d 行）"
             % ("一致" if t["equal"] else "有差异", t["live_lines"], t["cache_lines"]))
    if not t["equal"]:
        L.append("        live  %s" % t["live_sha256"][:16])
        L.append("        cache %s" % t["cache_sha256"][:16])
    if res["manifest"]:
        i, s = res["img"], res["sections"]
        L.append("  图片：快检 %s / 清单 %s（%s）｜隐藏 %s / %s"
                 % (i["live"], i["baseline"], "一致" if i["equal"] else "不一致", i["hidden_live"], i["hidden_baseline"]))
        md5_txt = {True: "一致", False: "不一致", None: "无法核对（清单缺 imageMd5 或快检图无 md5 → 降级）"}[i.get("md5_equal")]
        L.append("  图片 md5：快检 %s 张（%s）" % (i.get("live_md5_count"), md5_txt))
        L.append("  章节：快检 %s / 清单 %s（%s）"
                 % (s["live"], s["baseline"], "一致" if s["equal"] else "不一致"))
    else:
        L.append("  图片/章节：未提供清单，未核对（结论降级 ZERO_DIFF_TEXT）")
    L.append("  快检产物：%s" % res["live_meta"])
    L.append("  采集缓存：%s" % res["cache_dir"])
    if res["verdict"] == "ZERO_DIFF":
        L.append("  → 快路径：只登记「确认+改名/文档头更新」＋差异报告（零差异证据），不深采")
    elif res["verdict"] == "ZERO_DIFF_TEXT":
        L.append("  → 文本零差异；图片 md5/章节未核对（降级）——不得直接免深采；需深采回填清单(imageMd5)后再判")
    else:
        L.append("  → 交深采（collect_lanhu_req.js 全流程 + 四道闸门）")
    return "\n".join(L)


# ────────────────────────── selftest ──────────────────────────

def selftest():
    tmp = Path(tempfile.mkdtemp(prefix="qc_"))
    cache_root = tmp / "collect_cache"
    qc_root = tmp / "quickcheck"
    mf_root = tmp / "manifests"
    menu = "配送价格 11.30/12.24"
    sm = safe_menu(menu)

    cache_dir = cache_root / sm / "2026-12-15T03-48-00"
    cache_dir.mkdir(parents=True)
    src = "993|100|span|||一、配送价格（配送费、快递费）\n1050|100|span|||配送费按重量段计费\n2000|50|input|||中通冷链"
    (cache_dir / "leaves_text.txt").write_text(src + "\n", encoding="utf-8")
    mf_root.mkdir(parents=True)
    mf_doc = mf_root / "doc.json"
    mf_doc.write_text(json.dumps({"menu": menu, "realImgs": 3, "hiddenImgs": 0, "sections": 1,
                                  "imageMd5": ["h1", "h2", "h3"]}, ensure_ascii=False), encoding="utf-8")

    def mk_live(name, text, img=3, heads=1, md5s=None):
        d = qc_root / sm / name
        d.mkdir(parents=True)
        (d / "leaves_text.txt").write_text(text + "\n", encoding="utf-8")
        if md5s is None:
            md5s = ["h1", "h2", "h3"][:img] if img <= 3 else ["h%d" % k for k in range(1, img + 1)]
        (d / "meta.json").write_text(json.dumps({"menu": menu, "outDir": str(d), "imgCount": img,
                                                 "hiddenImgs": 0,
                                                 "imgs": [{"md5": m, "hidden": False} for m in md5s],
                                                 "headings": ["一、配送价格（配送费、快递费）"] * heads},
                                                ensure_ascii=False), encoding="utf-8")
        return d / "meta.json"

    cases = []
    # 1) 零差异（同样文本，空白不同也能归一化；不动 ||| 分隔符；md5 集合一致）
    m1 = mk_live("2026-12-15T10-00-00", src.replace("配送费按重量段计费", "配送费 按 重量段 计费"))
    r = compare(menu, m1, cache_root, mf_doc, qc_root)
    cases.append(("零差异", r["verdict"] == "ZERO_DIFF"))
    # 2) 文本差异
    m2 = mk_live("2026-12-15T10-01-00", src.replace("配送费按重量段计费", "配送费按单一口价计费"))
    r = compare(menu, m2, cache_root, mf_doc, qc_root)
    cases.append(("文本差异", r["verdict"] == "DIFF" and not r["text"]["equal"]))
    # 3) 图片数不一致 → DIFF
    m3 = mk_live("2026-12-15T10-02-00", src, img=5)
    r = compare(menu, m3, cache_root, mf_doc, qc_root)
    cases.append(("图片数不一致", r["verdict"] == "DIFF" and r["img"]["equal"] is False))
    # 4) 无采集缓存 → ValueError
    try:
        compare("没有缓存的菜单", m3, cache_root, None, qc_root)
        cases.append(("无缓存报错", False))
    except ValueError:
        cases.append(("无缓存报错", True))
    # 5) 无快检产物 → ValueError
    try:
        compare(menu, None, cache_root, None, tmp / "empty_qc")
        cases.append(("无快检产物报错", False))
    except ValueError:
        cases.append(("无快检产物报错", True))
    # 6) 无清单 → 降级 ZERO_DIFF_TEXT
    mf_root2 = mf_root.rename(tmp / "manifests_bak")
    try:
        global DEFAULT_MANIFEST_ROOT
        old = DEFAULT_MANIFEST_ROOT
        DEFAULT_MANIFEST_ROOT = tmp / "no_manifests"
        r = compare(menu, m1, cache_root, None, qc_root)
        cases.append(("无清单降级", r["verdict"] == "ZERO_DIFF_TEXT"))
    finally:
        DEFAULT_MANIFEST_ROOT = old
        mf_root2.rename(mf_root)
    # 7) sourceLines 归一化（input 行/空行）
    txt = source_lines_text("1|2|span|||甲\n\n3|4|input|||乙 丙\n")
    cases.append(("sourceLines 归一化", txt == "甲\n乙丙"))
    # 8) 图片数相同但 md5 不同 → DIFF（2026-12-17 加固：同数换图不得判零差异）
    m8 = mk_live("2026-12-15T10-03-00", src, md5s=["h1", "h2", "x"])
    r = compare(menu, m8, cache_root, mf_doc, qc_root)
    cases.append(("图片同数换图→DIFF", r["verdict"] == "DIFF" and r["img"]["md5_equal"] is False))
    # 9) 旧清单无 imageMd5 → 降级 ZERO_DIFF_TEXT（不得免深采）
    mf_doc.write_text(json.dumps({"menu": menu, "realImgs": 3, "hiddenImgs": 0, "sections": 1}, ensure_ascii=False), encoding="utf-8")
    try:
        m9 = mk_live("2026-12-15T10-04-00", src)
        r = compare(menu, m9, cache_root, mf_doc, qc_root)
        cases.append(("旧清单缺 imageMd5→降级", r["verdict"] == "ZERO_DIFF_TEXT" and r["img"]["md5_equal"] is None))
    finally:
        mf_doc.write_text(json.dumps({"menu": menu, "realImgs": 3, "hiddenImgs": 0, "sections": 1,
                                      "imageMd5": ["h1", "h2", "h3"]}, ensure_ascii=False), encoding="utf-8")

    bad = 0
    for name, okk in cases:
        print(("PASS " if okk else "FAIL ") + name)
        bad += 0 if okk else 1
    print("---- %d/%d 通过 ----" % (len(cases) - bad, len(cases)))
    return 0 if bad == 0 else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--menu", help="树内菜单名（逐字；快检与缓存都按它定位）")
    ap.add_argument("--live-meta", help="快检 meta.json（省略取 out/quickcheck/<菜单>/ 最新）")
    ap.add_argument("--cache-root", default=str(DEFAULT_CACHE_ROOT))
    ap.add_argument("--manifest", help="结构化清单（省略按 menu 字段在 out/manifests 自动找）")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        sys.exit(selftest())
    if not a.menu:
        ap.error("需 --menu（或 --selftest）")
    try:
        res = compare(a.menu, a.live_meta, Path(a.cache_root), a.manifest)
    except ValueError as e:
        print("[lanhu_quickcheck] ERROR：%s" % e)
        sys.exit(2)
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=1))
    else:
        print(render(res))
    sys.exit(0 if res["verdict"].startswith("ZERO_DIFF") else 1)


if __name__ == "__main__":
    main()
