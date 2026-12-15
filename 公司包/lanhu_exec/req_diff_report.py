# -*- coding: utf-8 -*-
"""req_diff_report.py — 需求重采差异段对比报告（v1.1 2026-12-14）

解决：优化需求重采后"人工 diff 判读哪些段变了、要不要传导用例"的环节（技能 §五 要求"变更摘要呈报拍板"）。

用法：
  python req_diff_report.py --old <旧版md> --new <新版md> [--out <报告md>] [--json]
  可选：--old-manifest <json> --new-manifest <json>（比 img_urls 的 md5 hash 集）

判定：退出码 0 = 零差异；1 = 有差异（报告已写出）。
归一化：剔除"采集时间/入库注记"行、HTML 注释、首尾/连续空行。
切块：markdown 标题 / 「优化点X：」行 / 「一、二、…」中文章标题行；块 key 去迭代号（9.22→{V}）后可比；
      一级标题块视为文档头（__HEAD__），不参与正文差异。
输出：汇总（新增/删除/修改段数、图片增删）+ 逐段明细（章节/旧文摘录/新文摘录/初判传导建议）。
"""
import argparse, io, json, os, re, sys
import difflib

IMG_RE = re.compile(r"!\[[^\]]*\]\(([^)]+)\)")
SPLIT_RE = re.compile(r"^(?:#{1,4}\s+.*|优化点[一二三四五六七八九十十六]+[：:].*|[一二三四五六七八九十]+、.*)$")


def load_text(p):
    t = io.open(p, encoding="utf-8").read().replace("\r\n", "\n")
    t = re.sub(r"<!--.*?-->", "", t, flags=re.S)
    lines = []
    for ln in t.split("\n"):
        s = ln.strip()
        if re.match(r"^>\s*采集时间[:：]", s):
            continue
        if re.match(r"^>\s*\*\*入库注记", s):
            continue
        lines.append(ln.rstrip())
    out = []
    for ln in lines:
        if not ln.strip() and out and not out[-1].strip():
            continue
        out.append(ln)
    return "\n".join(out).strip("\n")


def norm_head(h):
    x = re.sub(r"\d+(?:\.\d+)+", "{V}", h)
    return re.sub(r"\s+", " ", x).strip()


def split_blocks(text):
    blocks, cur_head, cur_body = [], "__HEAD__", []
    for ln in text.split("\n"):
        if SPLIT_RE.match(ln.strip()):
            blocks.append((cur_head, cur_body))
            cur_head, cur_body = ln.strip(), []
        else:
            cur_body.append(ln)
    blocks.append((cur_head, cur_body))
    out = []
    for h, b in blocks:
        key = "__HEAD__" if h.startswith("# ") else norm_head(h)
        out.append((key, b, h))
    return out


def norm_body(body):
    out = []
    for x in body:
        if not x.strip():
            continue
        m = IMG_RE.search(x)
        if m:
            # 图片行只保留图名（去目录前缀），图内容差异由图片层 hash/集合比对负责
            out.append("![IMG](%s)" % os.path.basename(m.group(1)))
        else:
            out.append(x)
    return "\n".join(out)


def img_set(text):
    return {os.path.basename(m) for m in IMG_RE.findall(text)}


def manifest_imgs(p):
    if not p or not os.path.exists(p):
        return None
    try:
        d = json.load(io.open(p, encoding="utf-8"))
    except Exception:
        return None
    urls = d.get("img_urls") or d.get("images") or []
    hs = set()
    for u in urls:
        m = re.search(r"md5__([0-9a-f]{8})", str(u))
        if m:
            hs.add(m.group(1))
    return hs or None


def guess(h, plus=None):
    txt = h + " " + " ".join((plus or [])[:5])
    if "优化点" in txt:
        return "疑似新增迭代/优化点 → 传导用例（呈报拍板）"
    if "迭代" in txt or "{V}" in h:
        return "迭代号/版本表变化 → 传导（版本对齐）"
    if "隐藏图" in txt or "待定位" in txt:
        return "隐藏面板变化 → 目检截图"
    return "需人工判读"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--old", required=True)
    ap.add_argument("--new", required=True)
    ap.add_argument("--old-manifest")
    ap.add_argument("--new-manifest")
    ap.add_argument("--out")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    ot, nt = load_text(a.old), load_text(a.new)
    ob, nb = split_blocks(ot), split_blocks(nt)
    omap = {h: b for h, b, _r in ob if h != "__HEAD__"}
    nmap = {h: b for h, b, _r in nb if h != "__HEAD__"}
    order = [h for h, _b, _r in nb if h != "__HEAD__"] + [h for h, _b, _r in ob if h != "__HEAD__" and h not in nmap]

    added, removed, changed, same = [], [], [], 0
    for h in order:
        o = norm_body(omap[h]) if h in omap else None
        n = norm_body(nmap[h]) if h in nmap else None
        if o is None:
            added.append((h, n)); continue
        if n is None:
            removed.append((h, o)); continue
        if o == n:
            same += 1; continue
        ol, nl = o.split("\n"), n.split("\n")
        diff = [d for d in difflib.unified_diff(ol, nl, lineterm="", n=1) if d.startswith(("+", "-")) and not d.startswith(("+++", "---"))]
        changed.append((h, [d for d in diff if d.startswith("-")][:6], [d for d in diff if d.startswith("+")][:6]))

    oimgs, nimgs = img_set(ot), img_set(nt)
    img_add, img_del = sorted(nimgs - oimgs), sorted(oimgs - nimgs)
    om, nm = manifest_imgs(a.old_manifest), manifest_imgs(a.new_manifest)
    hash_delta = (sorted(nm - om), sorted(om - nm)) if (om and nm) else (None, None)

    total = len(added) + len(removed) + len(changed)
    zero = (total == 0 and not img_add and not img_del and not (hash_delta and (hash_delta[0] or hash_delta[1])))
    verdict = "零差异" if zero else "有差异"

    L = ["# 需求重采差异段对比报告", "",
         "> 旧版：`%s`" % os.path.basename(a.old),
         "> 新版：`%s`" % os.path.basename(a.new),
         "> 归一化：剔除采集时间/入库注记/HTML 注释/空行；块 key 去迭代号后可比；文档头不参与正文差异",
         "> 结论：**%s**（新增 %d 段 / 删除 %d 段 / 修改 %d 段 / 相同 %d 段；图片 新增 %d·消失 %d）" % (
             verdict, len(added), len(removed), len(changed), same, len(img_add), len(img_del)), ""]
    if added:
        L += ["## 一、新增段", "| 章节 | 新文摘录（前 3 行） | 初判 |", "| --- | --- | --- |"]
        for h, body in added:
            ex = " / ".join([x for x in body.split("\n") if x.strip()][:3])[:300].replace("|", "｜")
            L.append("| %s | %s | %s |" % (h.replace("|", "｜"), ex, guess(h, body.split("\n")[:5])))
        L.append("")
    if removed:
        L += ["## 二、删除段", "| 章节 | 旧文摘录（前 3 行） | 初判 |", "| --- | --- | --- |"]
        for h, body in removed:
            ex = " / ".join([x for x in body.split("\n") if x.strip()][:3])[:300].replace("|", "｜")
            L.append("| %s | %s | 段被删除 → 确认是否下线/合并 |" % (h.replace("|", "｜"), ex))
        L.append("")
    if changed:
        L += ["## 三、修改段", "| 章节 | 旧文（删去行） | 新文（新增行） | 初判 |", "| --- | --- | --- | --- |"]
        for h, minus, plus in changed:
            ms = " / ".join(x[1:].strip() for x in minus)[:240].replace("|", "｜")
            ps = " / ".join(x[1:].strip() for x in plus)[:240].replace("|", "｜")
            L.append("| %s | %s | %s | %s |" % (h.replace("|", "｜"), ms or "（空）", ps or "（空）", guess(h, plus)))
        L.append("")
    if img_add or img_del or (hash_delta and (hash_delta[0] or hash_delta[1])):
        L += ["## 四、图片层", "| 项 | 明细 |", "| --- | --- |"]
        if img_add:
            L.append("| 新增图 | %s |" % "、".join(img_add[:10]))
        if img_del:
            L.append("| 消失图 | %s |" % "、".join(img_del[:10]))
        if hash_delta and hash_delta[0]:
            L.append("| 图片 hash 新增（manifest） | %s |" % "、".join(hash_delta[0][:10]))
        if hash_delta and hash_delta[1]:
            L.append("| 图片 hash 消失（manifest） | %s |" % "、".join(hash_delta[1][:10]))
        L.append("")
    if zero:
        L += ["## 结论", "归一化后正文与图片均无差异 → **无需传导用例**；仅登记复核时间。",
              "> 注：本比对为内容层（文字/图片 hash/结构），**视觉层（排版/颜色/位置）不比对**；隐藏面板未展开。", ""]
    L.append("> 下一步：按技能 §五 把本报告呈报用户拍板「哪些变化传导到用例」；禁自行回写用例文件。")

    report = "\n".join(L)
    if a.out:
        io.open(a.out, "w", encoding="utf-8", newline="\n").write(report)
        print("[OK] 报告: %s" % a.out)
    else:
        print(report)
    if a.json:
        print(json.dumps({"verdict": verdict, "added": len(added), "removed": len(removed), "changed": len(changed),
                          "same": same, "img_add": img_add, "img_del": img_del}, ensure_ascii=False))
    sys.exit(0 if zero else 1)


if __name__ == "__main__":
    main()
