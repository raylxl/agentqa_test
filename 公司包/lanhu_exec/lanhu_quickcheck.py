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

清单自动选择：按 menu 字段匹配后，优先取带非空 imageMd5 的最新清单；都没有则退回最新清单并降级。

用法：
  # ① 先跑快检（池化租实例）：
  bash ../jt_exec/pool_run.sh lanhu_quickcheck.js --menu "<树内菜单名>"
  # ② 再比对（--live-meta 省略时取 out/quickcheck/<菜单>/ 最新一份）：
  python -X utf8 lanhu_quickcheck.py --menu "<树内菜单名>" [--live-meta <meta.json>] \
      [--cache-root out/collect_cache] [--manifest out/manifests/<文档>.json] [--json]
  # 旧清单缺 imageMd5：用本次快检 meta 回填（先备份 .bak_<时间戳>）后重判
  python -X utf8 lanhu_quickcheck.py --menu "<树内菜单名>" --backfill-md5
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
import shutil
import sys
import tempfile
from datetime import datetime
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
    """按 menu 字段在清单目录里找对应清单（找不到返回 None）

    优先带非空 imageMd5 的清单，其次版本号/mtime 最新的；都没有 md5 时退回最新清单，
    由 compare 按 ZERO_DIFF_TEXT 降级。
    """
    if not manifest_root.is_dir():
        return None
    hits = []
    for f in manifest_root.glob("*.json"):
        try:
            d = json.loads(read_text(f))
        except Exception:
            continue
        if (d.get("menu") or "").strip() != (menu or "").strip():
            continue
        md5 = d.get("imageMd5")
        has_md5 = isinstance(md5, list) and bool(md5) and all(isinstance(x, str) and x.strip() for x in md5)
        m = re.search(r"_v(\d+)", f.stem)
        try:
            mtime = f.stat().st_mtime
        except OSError:
            mtime = 0
        hits.append(((1 if has_md5 else 0, int(m.group(1)) if m else -1, mtime, f.name), f, d))
    if not hits:
        return None
    _key, f, d = max(hits, key=lambda x: x[0])
    return f, d


def load_live_meta(menu: str, live_meta_path=None, qc_root=DEFAULT_QC_ROOT):
    """→ (meta 路径, meta dict)；--live-meta 省略时取快检目录最新一份"""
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
    return mp, json.loads(read_text(mp))


def backfill_md5(menu: str, live_meta_path=None, manifest_path=None, qc_root=DEFAULT_QC_ROOT):
    """把本次快检 meta 的可见图 md5 回填进清单（原文件先备份 .bak_<时间戳>）"""
    mp, meta = load_live_meta(menu, live_meta_path, qc_root)
    live_imgs = [i for i in (meta.get("imgs") or []) if not i.get("hidden")]
    md5s = [str(i.get("md5") or "").strip() for i in live_imgs]
    if not live_imgs or not all(md5s):
        raise ValueError("快检 meta 无可见图片 md5（%s），无法回填；先重跑 lanhu_quickcheck.js" % mp)
    if manifest_path:
        mf = Path(manifest_path)
        if not mf.is_file():
            raise ValueError("清单不存在：%s" % mf)
    else:
        found = find_manifest(menu, DEFAULT_MANIFEST_ROOT)
        if not found:
            raise ValueError("未找到 menu=%s 的清单，无法回填 imageMd5" % menu)
        mf = found[0]
    data = json.loads(read_text(mf))
    backup = mf.with_name(mf.name + ".bak_" + datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
    shutil.copy2(mf, backup)
    data["imageMd5"] = sorted(md5s)
    mf.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return mf, backup, sorted(md5s)


def compare(menu: str, live_meta_path=None, cache_root=DEFAULT_CACHE_ROOT,
            manifest_path=None, qc_root=DEFAULT_QC_ROOT):
    """→ dict（verdict/text/img/sections 明细）；异常抛 ValueError"""
    # 快检 meta
    mp, meta = load_live_meta(menu, live_meta_path, qc_root)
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
    live_imgs = [i for i in (meta.get("imgs") or []) if not i.get("hidden")]
    hidden_imgs = [i for i in (meta.get("imgs") or []) if i.get("hidden")]
    hidden_ok = None
    if manifest is not None:
        base_imgs = int(manifest.get("realImgs") or 0)
        base_secs = int(manifest.get("sections") or 0)
        # 2026-12-17 修：meta.imgCount 含隐藏图，manifest.realImgs 只算可见图——
        # 税务（4 vs 3）/销项（8 vs 2）因此假报 DIFF；有 imgs 明细时按 non-hidden 数量比
        if meta.get("imgs"):
            img_ok = len(live_imgs) == base_imgs
        else:
            img_ok = int(meta.get("imgCount") or 0) == base_imgs
        sec_ok = len(meta.get("headings") or []) == base_secs
        if manifest.get("hiddenImgs") is not None and meta.get("imgs"):
            hidden_ok = len(hidden_imgs) == int(manifest.get("hiddenImgs") or 0)

    # 图片 md5 集合比对（2026-12-17 加固）：清单 imageMd5 与快检 meta.imgs(non-hidden).md5 排序后须相等；
    # 任一侧缺 md5（旧清单/图 URL 非内容寻址）→ None 降级，不得判 ZERO_DIFF
    base_md5 = manifest.get("imageMd5") if manifest is not None else None
    live_md5 = sorted(str(i.get("md5") or "") for i in live_imgs)
    if (isinstance(base_md5, list) and len(base_md5) == len(live_imgs)
            and all(str(x or "") for x in base_md5) and all(live_md5)):
        md5_ok = sorted(str(x) for x in base_md5) == live_md5
    else:
        md5_ok = None

    if md5_ok is False:
        verdict = "DIFF"          # md5 明确不一致=有差异，不是降级
    elif text_equal and (img_ok is None or (img_ok and sec_ok and (hidden_ok is None or hidden_ok))):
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
        "img": {"live": len(live_imgs) if meta.get("imgs") else meta.get("imgCount"),
                "baseline": (manifest or {}).get("realImgs"),
                "equal": img_ok, "hidden_live": len(hidden_imgs) if meta.get("imgs") else meta.get("hiddenImgs"),
                "hidden_baseline": (manifest or {}).get("hiddenImgs"), "hidden_equal": hidden_ok,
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
        L.append("  → 文本零差异；图片 md5/章节未核对（降级）——先用 --backfill-md5 回填清单后重判，仍降级则不得免深采")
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
    # 10) 2026-12-17：meta.imgCount 含隐藏图不得对 realImgs 误报 DIFF（3 可见 + 1 隐藏）
    d10 = qc_root / sm / "2026-12-15T10-05-00"
    d10.mkdir(parents=True)
    (d10 / "leaves_text.txt").write_text(src + "\n", encoding="utf-8")
    (d10 / "meta.json").write_text(json.dumps({
        "menu": menu, "outDir": str(d10), "imgCount": 4, "hiddenImgs": 1,
        "imgs": [{"md5": "h1", "hidden": False}, {"md5": "h2", "hidden": False},
                 {"md5": "h3", "hidden": False}, {"md5": "hh", "hidden": True}],
        "headings": ["一、配送价格（配送费、快递费）"]}, ensure_ascii=False), encoding="utf-8")
    mf_doc.write_text(json.dumps({"menu": menu, "realImgs": 3, "hiddenImgs": 1, "sections": 1,
                                  "imageMd5": ["h1", "h2", "h3"]}, ensure_ascii=False), encoding="utf-8")
    r = compare(menu, d10 / "meta.json", cache_root, mf_doc, qc_root)
    cases.append(("隐藏图不误报（3可见+1隐藏）",
                   r["verdict"] == "ZERO_DIFF" and r["img"]["equal"] is True and r["img"]["hidden_equal"] is True))
    # 11) 清单自动选择：旧版带 imageMd5 优先于新版无 md5（都无则退回最新）
    mf_pref = tmp / "manifests_pref"
    mf_pref.mkdir()
    (mf_pref / "doc_v9.json").write_text(json.dumps({"menu": menu, "realImgs": 3, "sections": 1},
                                                    ensure_ascii=False), encoding="utf-8")
    (mf_pref / "doc_v2.json").write_text(json.dumps({"menu": menu, "realImgs": 3, "sections": 1,
                                                     "imageMd5": ["h1", "h2", "h3"]},
                                                    ensure_ascii=False), encoding="utf-8")
    found = find_manifest(menu, mf_pref)
    cases.append(("清单优先带 imageMd5", found is not None and found[0].name == "doc_v2.json"))
    # 12) --backfill-md5：回填后 ZERO_DIFF_TEXT → ZERO_DIFF，且原清单有 .bak_ 备份
    mf_bf = tmp / "backfill.json"
    mf_bf.write_text(json.dumps({"menu": menu, "realImgs": 3, "hiddenImgs": 0, "sections": 1},
                                ensure_ascii=False), encoding="utf-8")
    try:
        mf2, bak, md5s = backfill_md5(menu, m1, mf_bf, qc_root)
        r = compare(menu, m1, cache_root, str(mf2), qc_root)
        ok_bf = (r["verdict"] == "ZERO_DIFF" and bak.is_file()
                 and json.loads(read_text(mf_bf)).get("imageMd5") == md5s == ["h1", "h2", "h3"])
    except ValueError:
        ok_bf = False
    cases.append(("回填 md5 → ZERO_DIFF（留备份）", ok_bf))
    # 13) 快检图无 md5 且不可回填 → 仍降级 ZERO_DIFF_TEXT
    d_no = qc_root / sm / "2026-12-15T10-06-00"
    d_no.mkdir(parents=True)
    (d_no / "leaves_text.txt").write_text(src + "\n", encoding="utf-8")
    (d_no / "meta.json").write_text(json.dumps({
        "menu": menu, "outDir": str(d_no), "imgCount": 1, "hiddenImgs": 0,
        "imgs": [{"md5": "", "hidden": False}],
        "headings": ["一、配送价格（配送费、快递费）"]}, ensure_ascii=False), encoding="utf-8")
    mf_no = tmp / "no_md5.json"
    mf_no.write_text(json.dumps({"menu": menu, "realImgs": 1, "sections": 1}, ensure_ascii=False), encoding="utf-8")
    r = compare(menu, d_no / "meta.json", cache_root, mf_no, qc_root)
    try:
        backfill_md5(menu, d_no / "meta.json", mf_no, qc_root)
        blocked = False
    except ValueError:
        blocked = True
    cases.append(("缺 md5 不可回填仍降级", r["verdict"] == "ZERO_DIFF_TEXT" and blocked))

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
    ap.add_argument("--backfill-md5", action="store_true",
                    help="用本次快检 meta 的可见图 md5 回填清单（先备份）后重判")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        sys.exit(selftest())
    if not a.menu:
        ap.error("需 --menu（或 --selftest）")
    try:
        if a.backfill_md5:
            mf, bak, md5s = backfill_md5(a.menu, a.live_meta, a.manifest)
            print("[lanhu_quickcheck] 已回填 imageMd5 %d 张 → %s（备份 %s）"
                  % (len(md5s), mf, bak), file=sys.stderr)
            res = compare(a.menu, a.live_meta, Path(a.cache_root), str(mf))
        else:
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
