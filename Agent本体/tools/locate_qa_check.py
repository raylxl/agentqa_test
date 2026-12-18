# -*- coding: utf-8 -*-
"""locate_qa_check.py — 定位/答疑数据机检与骨架生成（v1 2026-12-18）

定位与答疑前先跑本脚本：只读清点需求正本/理解说明/清单/域标准/治理 JSON 的版本行、
行数与 sha256，统计待产品确认清单的 Q 总数/已答/撤回/待答，并与文首计数交叉核对；
随后生成 `_定位结论.md`、`_答疑复核.md` 骨架，判族/租户/适用集/是否需提问留给模型填。

用法：
  python -X utf8 locate_qa_check.py --req <需求正本> --understand <理解说明> \
      --confirm <待产品确认清单> --domain <域标准> --governance <_治理.json> \
      [--out-dir <线目录>]
  python -X utf8 locate_qa_check.py --selftest

退出码：0=完成（含计数不一致，已写入骨架）；2=输入缺失/不可读。
"""
import argparse
import hashlib
import io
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

QRE = re.compile(r"^Q(\d+)(?:\s*[~～\-]\s*Q?(\d+))?$")
VER_RE = re.compile(r"当前版本|内容修订|版本\s*[:：]|\bv\d+(?:\.\d+)*\b", re.I)


def read_text(p):
    return Path(p).read_text(encoding="utf-8-sig", errors="replace")


def file_info(path):
    p = Path(path)
    raw = p.read_bytes()
    text = raw.decode("utf-8-sig", errors="replace")
    version = version_line(p, text)
    return {"path": str(p.resolve()), "version": version, "lines": len(text.splitlines()),
            "sha256": hashlib.sha256(raw).hexdigest()}


def version_line(path, text):
    p = Path(path)
    if p.suffix.lower() == ".json":
        try:
            obj = json.loads(text)
            for key in ("schema_version", "version"):
                if obj.get(key):
                    return "%s=%s" % (key, obj[key])
        except ValueError:
            pass
    for ln in text.splitlines()[:60]:
        s = ln.strip()
        if s and VER_RE.search(s):
            return re.split(r"[；。]", s, maxsplit=1)[0][:120]
    m = re.search(r"_v(\d+(?:\.\d+)*)(?=[._]|$)", p.stem)
    if m:
        return "文件名版本 v%s" % m.group(1)
    return "（未标注版本）"


def parse_checklist(path):
    """→ (Q 明细 {num: status}, 文首计数 dict, 不一致列表)"""
    text = read_text(path)
    rows = {}
    in_summary = False
    for ln in text.splitlines():
        s = ln.strip()
        if "待答复汇总表" in s:
            in_summary = True
            continue
        if in_summary and s.startswith("## "):
            break
        if not in_summary or not s.startswith("|"):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if len(cells) < 2:
            continue
        m = QRE.match(cells[0].replace(" ", ""))
        if not m:
            continue
        lo = int(m.group(1))
        hi = int(m.group(2) or lo)
        status = cells[-1]
        for q in range(lo, hi + 1):
            rows[q] = status
    if not rows:                                  # 兜底：全文找 Q 明细行
        for ln in text.splitlines():
            s = ln.strip()
            if not s.startswith("|"):
                continue
            cells = [c.strip() for c in s.strip("|").split("|")]
            if len(cells) >= 2 and QRE.match(cells[0].replace(" ", "")):
                m = QRE.match(cells[0].replace(" ", ""))
                rows[int(m.group(1))] = cells[-1]
    stats = {"total": len(rows), "answered": 0, "withdrawn": 0, "pending": 0}
    for status in rows.values():
        if "撤回" in status or "作废" in status:
            stats["withdrawn"] += 1
        elif "已答" in status or "已答复" in status or "已回写" in status:
            stats["answered"] += 1
        else:
            stats["pending"] += 1
    head = "\n".join(text.splitlines()[:40])
    header = {}
    m = re.search(r"(\d+)\s*项已答(?:复)?", head)
    if m:
        header["answered"] = int(m.group(1))
    m = re.search(r"(\d+)\s*项撤回", head)
    if m:
        header["withdrawn"] = int(m.group(1))
    m = re.search(r"[（(]\s*(\d+)\s*项[，,]\s*待答", head)
    if m:
        header["total"] = int(m.group(1))
    m = re.search(r"待答\s*(\d+)", head)
    if m:
        header["pending"] = int(m.group(1))
    mismatch = []
    for key, label in (("total", "总数"), ("answered", "已答"), ("withdrawn", "撤回"), ("pending", "待答")):
        if key in header and header[key] != stats[key]:
            mismatch.append("%s：文首 %d / 表内 %d" % (label, header[key], stats[key]))
    return stats, header, mismatch, rows


def build_locate(infos, label):
    L = ["# _定位结论（%s）" % label, "",
         "> 由 `locate_qa_check.py` 生成：文件版本/行数/sha256 与清单计数已机检；判族、判租户、",
         "> 适用集、是否需提问等判断项由模型填写（`[模型填写]`）。", "",
         "## 一、文件数据（只读）", "",
         "| 件 | 路径 | 版本行 | 行数 | sha256 |",
         "| --- | --- | --- | ---: | --- |"]
    for name, info in infos:
        L.append("| %s | `%s` | %s | %d | `%s` |"
                 % (name, info["path"], info["version"].replace("|", "／"), info["lines"], info["sha256"]))
    L += ["", "## 二、标准定位（模型填写）", "",
          "- 判族：[模型填写]",
          "- 判租户：[模型填写]",
          "- 适用集：[模型填写]",
          "- 是否需提问：[模型填写]",
          "- 版本核对：[模型填写]（已机检的版本/行数/hash 见上表）", "",
          "## 三、结论", "",
          "[模型填写]", "",
          "> BRIEF 首行可引用：[模型填写]", ""]
    return "\n".join(L)


def build_qa(infos, stats, header, mismatch, label):
    def line(name):
        info = dict(infos)[name]
        return "%s（%s；%d 行；sha256=%s…）" % (info["version"], info["path"], info["lines"], info["sha256"][:12])

    head_note = "一致" if not mismatch else "不一致（%s）" % "；".join(mismatch)
    L = ["# _答疑复核（%s）" % label, "",
         "> 复核对象：理解说明 %s；待产品确认清单 %s。" % (line("理解说明"), line("待产品确认清单")),
         "> 数据由 `locate_qa_check.py` 机检，答疑正文不在此复抄；模型只填判断项。", "",
         "## 一、复核结论", "",
         "| 项 | 数值/结论 |",
         "| --- | --- |",
         "| 疑问总数 | %d 项 |" % stats["total"],
         "| 已答 | %d 项 |" % stats["answered"],
         "| 撤回 | %d 项 |" % stats["withdrawn"],
         "| 未闭环/待答 | %d 项 |" % stats["pending"],
         "| 本轮提问 | [模型填写] |",
         "| 文首计数 vs 表内统计 | %s |" % head_note,
         "| 清单待答汇总（一行） | %d 项 / 已答 %d / 撤回 %d / 待答 %d |"
         % (stats["total"], stats["answered"], stats["withdrawn"], stats["pending"]), "",
         "## 二、版本锚点（来自定位）", "",
         "- 需求正本：%s" % line("需求正本"),
         "- 理解说明：%s" % line("理解说明"),
         "- 待产品确认清单：%s" % line("待产品确认清单"),
         "- 域标准：%s" % line("域标准"),
         "- 治理 JSON：%s" % line("治理 JSON"), "",
         "## 三、关键拍板复用清单", "",
         "[模型填写]", "",
         "## 四、未闭环项处置", "",
         "[模型填写]", "",
         "## 五、复用声明", "",
         "[模型填写]", ""]
    return "\n".join(L)


def write_generated(path, text):
    p = Path(path)
    if p.exists():
        bak = p.with_name(p.name + ".bak_" + datetime.now().strftime("%Y%m%d_%H%M%S_%f"))
        shutil.copy2(p, bak)
    with io.open(str(p), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def collect(args):
    paths = [("需求正本", args.req), ("理解说明", args.understand),
             ("待产品确认清单", args.confirm), ("域标准", args.domain),
             ("治理 JSON", args.governance)]
    infos = []
    for name, p in paths:
        if not p or not Path(p).is_file():
            raise ValueError("%s 不存在：%s" % (name, p))
        infos.append((name, file_info(p)))
    stats, header, mismatch, rows = parse_checklist(args.confirm)
    return infos, stats, header, mismatch, rows


def label_of(args):
    return Path(args.out_dir).name if args.out_dir and Path(args.out_dir).name else Path(args.req).stem


def selftest():
    tmp = Path(tempfile.mkdtemp(prefix="lq_"))
    req = tmp / "req_v8.md"
    req.write_text("# 需求\n\n> 采集时间: 2026-12-18\n", encoding="utf-8")
    und = tmp / "und_v3.md"
    und.write_text("# 理解\n\n> 当前版本：v3\n\n正文\n", encoding="utf-8")
    ck = tmp / "checklist.md"
    ck.write_text("""# 清单

> 当前版本：v2
> 当前状态：**2 项已答 + 1 项撤回（3 项，待答 0）**

## 五、待答复汇总表

| 编号 | 优先级 | 责任人 | 状态 |
| --- | --- | --- | --- |
| Q1 | P1 | 产品 | 已答 |
| Q2 | P1 | 产品 | 待答复 |
| Q3 | P1 | 产品 | 已撤回 |
""", encoding="utf-8")
    dom = tmp / "domain_v1.md"
    dom.write_text("# 域标准\n\n> 内容修订 v2\n", encoding="utf-8")
    gov = tmp / "_治理.json"
    gov.write_text(json.dumps({"schema_version": "1.0", "requirement": {"id": "T-1"}}), encoding="utf-8")
    out = tmp / "line"
    out.mkdir()
    args = argparse.Namespace(req=str(req), understand=str(und), confirm=str(ck),
                              domain=str(dom), governance=str(gov), out_dir=str(out))
    infos, stats, header, mismatch, rows = collect(args)
    locate = build_locate(infos, label_of(args))
    qa = build_qa(infos, stats, header, mismatch, label_of(args))
    write_generated(out / "_定位结论.md", locate)
    write_generated(out / "_答疑复核.md", qa)
    checks = [
        ("文件计数", len(infos) == 5 and all(i["lines"] > 0 and len(i["sha256"]) == 64 for _n, i in infos)),
        ("版本行", dict(infos)["需求正本"]["version"].startswith("文件名版本 v8")),
        ("清单统计", stats == {"total": 3, "answered": 1, "withdrawn": 1, "pending": 1}),
        ("计数交叉核对", bool(mismatch) and any("已答" in x for x in mismatch)),
        ("定位骨架留白", "_定位结论" in locate and "判族：[模型填写]" in locate),
        ("答疑骨架留白", "Q3" not in qa and "待答 1" in qa and "[模型填写]" in qa),
        ("落盘", (out / "_定位结论.md").is_file() and (out / "_答疑复核.md").is_file()),
    ]
    bad = 0
    for name, ok in checks:
        print(("PASS " if ok else "FAIL ") + name)
        bad += 0 if ok else 1
    print("---- %d/%d 通过 ----" % (len(checks) - bad, len(checks)))
    return 0 if bad == 0 else 1


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--req")
    ap.add_argument("--understand")
    ap.add_argument("--confirm")
    ap.add_argument("--domain")
    ap.add_argument("--governance")
    ap.add_argument("--out-dir", default=".")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not all((a.req, a.understand, a.confirm, a.domain, a.governance)):
        print("[ERROR] --req/--understand/--confirm/--domain/--governance 必填")
        return 2
    try:
        infos, stats, header, mismatch, rows = collect(a)
    except (ValueError, OSError) as e:
        print("[ERROR] %s" % e)
        return 2
    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    label = label_of(a)
    locate = build_locate(infos, label)
    qa = build_qa(infos, stats, header, mismatch, label)
    write_generated(out / "_定位结论.md", locate)
    write_generated(out / "_答疑复核.md", qa)
    print("[locate_qa_check] 文件 %d 份；清单 Q%d（已答 %d / 撤回 %d / 待答 %d）；文首对账：%s"
          % (len(infos), stats["total"], stats["answered"], stats["withdrawn"], stats["pending"],
             "一致" if not mismatch else "不一致（%s）" % "；".join(mismatch)))
    print("  → %s" % (out / "_定位结论.md"))
    print("  → %s" % (out / "_答疑复核.md"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
