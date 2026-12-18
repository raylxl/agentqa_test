# -*- coding: utf-8 -*-
r"""cleanup_archive.py — 归档保留期登记与到期提醒（P2-3 / 方案工作流 G(P2-x)）

规则：清理一律"移入 `_归档区\\`"；`_mig\` 等临时迁移目录登记保留期（默认 30 天），到期**提醒**而不是自动删；
      `_归档区\` 按《存放位置标准》§五 只进不出、可检索不删除，登记为长期保留（3650 天）。

用法：
  python cleanup_archive.py --discover        # 把 _归档区\ 与 _mig\ 下未登记目录补进登记表（created=目录 mtime）
  python cleanup_archive.py --check           # 列出已到期/临期/路径缺失；有到期项 exit 1
  python cleanup_archive.py --json

登记表：`D:\\tester\\ZCodetest\\_归档区\\_registry.json`
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

WS = Path("D:/tester/ZCodetest")
ARCHIVE_ROOT = WS / "_归档区"
MIG = Path("D:/tester/_mig")
REGISTRY = ARCHIVE_ROOT / "_registry.json"
DEFAULT_RETENTION = 30
ARCHIVE_LONG_RETENTION = 3650  # 《存放位置标准》§五：_归档区只进不出、可检索不删除


def load() -> dict:
    if REGISTRY.is_file():
        try:
            return json.loads(REGISTRY.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"retention_days_default": DEFAULT_RETENTION, "entries": []}


def save(reg: dict) -> None:
    ARCHIVE_ROOT.mkdir(parents=True, exist_ok=True)
    REGISTRY.write_text(json.dumps(reg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _created(p: Path) -> str:
    return dt.datetime.fromtimestamp(p.stat().st_mtime).astimezone().isoformat(timespec="seconds")


def discover(reg: dict) -> list[str]:
    known = {e["path"] for e in reg["entries"]}
    added = []
    for root in (ARCHIVE_ROOT, MIG):
        if not root.is_dir():
            continue
        for d in sorted(root.iterdir()):
            if not d.is_dir() or d == ARCHIVE_ROOT:
                continue
            key = str(d)
            if key in known:
                continue
            reason = ""
            if "quarantine" in d.name:
                reason = "含私钥/凭证的迁移分卷，保留 30 天后整目录删除"
            is_archive = (root == ARCHIVE_ROOT)
            note = reason or d.name
            if is_archive and not reason:
                note = d.name + "；按存放标准§五 _归档区只进不出、可检索不删除，长期保留"
            reg["entries"].append({
                "path": key,
                "created": _created(d),
                "retention_days": ARCHIVE_LONG_RETENTION if is_archive else DEFAULT_RETENTION,
                "note": note,
            })
            added.append(d.name)
    return added


def check(reg: dict) -> tuple[list[dict], list[dict], list[dict]]:
    today = dt.date.today()
    expired, soon, missing = [], [], []
    for e in reg["entries"]:
        p = Path(e["path"])
        if not p.exists():
            missing.append(e)
            continue
        try:
            created = dt.datetime.fromisoformat(e["created"]).date()
        except Exception:
            created = today
        age = (today - created).days
        keep = int(e.get("retention_days") or reg.get("retention_days_default", DEFAULT_RETENTION))
        item = {**e, "age_days": age, "due_in": keep - age}
        if age >= keep:
            expired.append(item)
        elif keep - age <= 5:
            soon.append(item)
    return expired, soon, missing


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="cleanup_archive", description="归档保留期提醒")
    ap.add_argument("--discover", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--days", type=int, default=DEFAULT_RETENTION)
    a = ap.parse_args(argv)

    reg = load()
    if a.discover:
        added = discover(reg)
        save(reg)
        print(f"[discover] 新登记 {len(added)} 项；共 {len(reg['entries'])} 项 → {REGISTRY}")
        for n in added:
            print(f"  + {n}")

    expired, soon, missing = check(reg)
    if a.json:
        print(json.dumps({"registry": str(REGISTRY), "total": len(reg["entries"]),
                          "expired": expired, "due_soon": soon, "missing": missing},
                         ensure_ascii=False, indent=2))
        return 1 if (a.check and expired) else 0

    print(f"归档登记：{len(reg['entries'])} 项（保留默认 {reg.get('retention_days_default')} 天）")
    print(f"  已到期 {len(expired)} / 5 天内到期 {len(soon)} / 登记但路径已不存在 {len(missing)}")
    for it in expired:
        print(f"  到期  {it['path']}  已 {it['age_days']} 天（保留 {it['retention_days']}）  {it['note']}")
    for it in soon:
        print(f"  临期  {it['path']}  还有 {it['due_in']} 天  {it['note']}")
    for it in missing:
        print(f"  缺失  {it['path']}（已不在磁盘，建议从登记表移除）")
    if a.check:
        print(f"  {'结论：无到期项' if not expired else '结论：有到期项，按政策归档或删除，并更新登记表'}")
        return 1 if expired else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
