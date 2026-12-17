# -*- coding: utf-8 -*-
"""gen_req_index.py — 需求文档索引（P1-6 / 方案工作流 H）

只读递归扫描 `{paths.需求文档}` 下 `*.md`（含分类子目录），按文件名 `_vN` 解析版本，输出 `_index.json`：
每个文件 → 相对路径 / 分类 / 基名 / 版本 / 是否现行（同基名最高版本）/ 更新时间 / 大小。

**不改任何需求文档**（只新增 `_index.json`）。

`--check` 红的三类：
1. 同一基名出现两个「同版本号」文件（现行候选不唯一）；
2. 出现了**基线之外**的无版本文件（首次 --write 会记录基线，之后新增未带版本的 → 红）；
3. 索引与实际磁盘漂移（文件增删改未重跑 --write）。

另有"采集清单对账"：若 `公司包\\lanhu_exec\\out\\manifests\\*.json` 存在，则比对磁盘缺项；目录不存在则跳过（不误红）。

用法：
  python gen_req_index.py --write
  python gen_req_index.py --check
  python gen_req_index.py --json
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agent_paths  # noqa: E402

VER_RE = re.compile(r"_v(\d+(?:\.\d+)?)\.md$", re.IGNORECASE)


def root() -> Path:
    p = agent_paths.resolve("需求文档")
    if p is None:
        raise SystemExit("[req_index] paths.需求文档 解析失败（先跑 agent_paths.py --doctor）")
    return Path(p)


def _ver_key(v: str | None):
    if not v:
        return None
    return tuple(int(x) for x in v.split("."))


def scan() -> dict:
    d = root()
    files = sorted(
        (p for p in d.rglob("*.md")
         if p.is_file()
         and "历史版本" not in p.relative_to(d).parts
         and "00_文档治理" not in p.relative_to(d).parts),
        key=lambda p: p.relative_to(d).as_posix())
    groups: dict[str, list[dict]] = defaultdict(list)
    entries = []
    unversioned = []
    for p in files:
        rel = p.relative_to(d).as_posix()
        m = VER_RE.search(p.name)
        ver = m.group(1) if m else None
        base = p.name[: m.start()] if m else p.stem
        e = {
            "file": rel,
            "category": rel.split("/")[0] if "/" in rel else "需求原文",
            "base": base,
            "version": ver,
            "mtime": dt.datetime.fromtimestamp(p.stat().st_mtime).astimezone().isoformat(timespec="seconds"),
            "size": p.stat().st_size,
        }
        entries.append(e)
        if ver is None:
            unversioned.append(rel)
        else:
            groups[base].append(e)

    dup_versions = []
    for base, items in groups.items():
        seen = defaultdict(list)
        for it in items:
            seen[it["version"]].append(it["file"])
        for ver, fs in seen.items():
            if len(fs) > 1:
                dup_versions.append({"base": base, "version": ver, "files": fs})
        top = max(items, key=lambda x: _ver_key(x["version"]))
        top_v = _ver_key(top["version"])
        for it in items:
            it["current"] = _ver_key(it["version"]) == top_v

    return {
        "generated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "root": str(d),
        "totals": {
            "文件": len(files),
            "带版本": len(files) - len(unversioned),
            "无版本": len(unversioned),
            "需求基名": len(groups),
        },
        "unversioned_baseline": sorted(unversioned),
        "duplicate_versions": dup_versions,
        "entries": entries,
    }


def manifests_check() -> list[str]:
    """采集清单 → 磁盘缺项（目录不存在则返回空，不误红）。"""
    base = Path(__file__).resolve().parents[2] / "公司包" / "lanhu_exec" / "out" / "manifests"
    if not base.is_dir():
        return []
    names = {p.name for p in root().rglob("*.md")}
    reds = []
    for mf in base.glob("*.json"):
        try:
            data = json.loads(mf.read_text(encoding="utf-8"))
        except Exception:
            continue
        docs = data.get("documents") or data.get("files") or []
        for doc in docs:
            name = doc if isinstance(doc, str) else (doc.get("name") or doc.get("file"))
            if name and name.endswith(".md") and name not in names:
                reds.append(f"{mf.name}: 清单登记 {name} 但磁盘缺失")
    return reds


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="gen_req_index", description="需求文档索引")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)

    idx = scan()
    target = root() / "_index.json"

    if a.json:
        print(json.dumps(idx, ensure_ascii=False, indent=2))
        return 0

    if a.check:
        reds = []
        if not target.is_file():
            print(f"[check] 缺少索引：{target}（先 --write）")
            return 1
        old = json.loads(target.read_text(encoding="utf-8"))
        if old.get("duplicate_versions"):
            reds.append(f"同版本重复文件 {len(old['duplicate_versions'])} 组（现行候选不唯一）")
        baseline = set(old.get("unversioned_baseline") or [])
        new_unv = set(idx["unversioned_baseline"]) - baseline
        if new_unv:
            reds.append(f"新增无版本文件（未进基线）：{sorted(new_unv)}")
        old_entries = {e["file"]: (e["version"], e["size"]) for e in old.get("entries", [])}
        cur_entries = {e["file"]: (e["version"], e["size"]) for e in idx["entries"]}
        added = sorted(set(cur_entries) - set(old_entries))
        removed = sorted(set(old_entries) - set(cur_entries))
        changed = sorted(k for k in set(cur_entries) & set(old_entries) if cur_entries[k] != old_entries[k])
        if added or removed or changed:
            reds.append(f"索引漂移：新增 {len(added)} / 删除 {len(removed)} / 变动 {len(changed)}（重跑 --write）")
            for k, label in ((added, "新增"), (removed, "删除"), (changed, "变动")):
                for x in k[:5]:
                    reds.append(f"  {label}：{x}")
        reds += manifests_check()
        for r in reds:
            print(f"  RED  {r}")
        print(f"  {'结论：一致（' + str(idx['totals']['文件']) + ' 份文档 / ' + str(idx['totals']['需求基名']) + ' 个需求）' if not reds else f'结论：{len(reds)} 处待处理'}")
        return 1 if reds else 0

    if a.write:
        target.write_text(json.dumps(idx, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        t = idx["totals"]
        print(f"[write] {target}")
        print(f"[write] 文件 {t['文件']}（带版本 {t['带版本']} / 无版本 {t['无版本']}）/ 需求基名 {t['需求基名']} / "
              f"同版本重复 {len(idx['duplicate_versions'])} 组")
        return 0

    t = idx["totals"]
    print(f"需求文档：{t['文件']} 份（带版本 {t['带版本']}，无版本 {t['无版本']}），需求基名 {t['需求基名']} 个")
    print(f"索引：{target}（{'已存在' if target.is_file() else '未生成，跑 --write'}）")
    for d in idx["duplicate_versions"]:
        print(f"  同版本重复：{d['base']} v{d['version']} → {d['files']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
