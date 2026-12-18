# -*- coding: utf-8 -*-
"""skill_lint.py — 技能完整性机检（2026-12-03 立）

四类问题：
1. 技能目录缺 `SKILL.md`；
2. `SKILL.md` 无 frontmatter，或 frontmatter 缺 `name` / `description`；
3. frontmatter 的 `name` 与目录名不一致（宿主按 name 发现技能，错位=装了也不出现）；
4. 正文引用的 `scripts/<文件>` 在本技能目录不存在，且全库也没有同名脚本（真断链）；
   另：引用 `~/.workbuddy/...` 等**外部宿主路径**时单独标 EXTERNAL，路径不存在则 WARN。

用法：
  python skill_lint.py            # 打印
  python skill_lint.py --check    # 有红即 exit 1
  python skill_lint.py --json
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

PACK = Path(__file__).resolve().parents[2]          # agentqa_test
ROOTS = [PACK / "Agent本体" / "skills", PACK / "公司包" / "skills"]
FM = re.compile(r"^---\r?\n(.*?)\r?\n---", re.S)
REF = re.compile(r"scripts/([A-Za-z0-9_\-.]+\.(?:js|cjs|mjs|py|ps1|sh))\b")
EXT_REF = re.compile(r"[~{][^\s`'\"]*?(?:\.workbuddy|\.claude|\.zcode)[^\s`'\"]*scripts/([A-Za-z0-9_\-.]+\.(?:js|cjs|mjs|py|ps1|sh))\b")
# 显式降级为「可选加速器」的外部脚本：未装/报错即跳过，不得判真断链。
# 键使用（技能名，脚本 basename），同时适用于普通 scripts/ 与外部宿主路径。
OPTIONAL_REFS = {
    ("usecase-executor", "probe.js"): "2026-12-08 降级为可选加速器：未装或报错即跳过，不得当成注册表无档",
}
# 预检项数口径对账（2026-12-17）：技能/SKILL 里写的"预检 N 项"须等于 precheck.py 声明的门数，
# 防 12-16 那次 11→13 改了脚本忘改文档（或反之）。
PRECHECK_PY = PACK / "Agent本体" / "skills" / "usecase-pipeline" / "scripts" / "precheck.py"
PRECHECK_CLAIM_RX = re.compile(r"(?:预检|precheck)[^\d\n]{0,8}?(\d+)\s*(?:项|道)")


def _precheck_declared() -> int | None:
    if not PRECHECK_PY.is_file():
        return None
    src = PRECHECK_PY.read_text(encoding="utf-8", errors="replace")
    m = re.search(r"^FULL_GATE_COUNT\s*=\s*(\d+)", src, re.M)   # 首选代码常量（防 docstring 漂移）
    if m:
        return int(m.group(1))
    m = re.search(r"传\s*--baseline-book\s*时\s*(\d+)\s*道", src)
    return int(m.group(1)) if m else None


def _all_scripts() -> set[str]:
    names = set()
    for root in ROOTS:
        if root.is_dir():
            for p in root.rglob("*"):
                if p.is_file():
                    names.add(p.name)
    return names


def lint() -> dict:
    known = _all_scripts()
    declared = _precheck_declared()
    rows = {"ok": [], "red": [], "warn": [], "external": []}
    seen = 0
    for root in ROOTS:
        if not root.is_dir():
            continue
        for d in sorted(p for p in root.iterdir() if p.is_dir()):
            f = d / "SKILL.md"
            if not f.is_file():
                rows["red"].append({"skill": d.name, "issue": "缺 SKILL.md"})
                continue
            seen += 1
            text = f.read_text(encoding="utf-8", errors="replace")
            m = FM.match(text)
            if not m:
                rows["red"].append({"skill": d.name, "issue": "无 frontmatter（宿主发现不了）"})
                fm = ""
            else:
                fm = m.group(1)
                name = re.search(r"^name:\s*(\S+)", fm, re.M)
                desc = re.search(r"^description:\s*\S", fm, re.M)
                if not name:
                    rows["red"].append({"skill": d.name, "issue": "frontmatter 缺 name"})
                elif name.group(1).strip() != d.name:
                    rows["red"].append({"skill": d.name, "issue": f"name={name.group(1)} 与目录名不一致"})
                if not desc:
                    rows["red"].append({"skill": d.name, "issue": "frontmatter 缺 description"})

            body_refs = set(REF.findall(text))
            for ref in sorted(body_refs):
                if (d / "scripts" / ref).is_file():
                    continue
                if (d.name, ref) in OPTIONAL_REFS:
                    rows["warn"].append({"skill": d.name, "issue": f"可选引用 scripts/{ref}（{OPTIONAL_REFS[(d.name, ref)]}）"})
                elif ref in known:
                    rows["warn"].append({"skill": d.name, "issue": f"跨技能引用 scripts/{ref}（能跑，但改动会耦合）"})
                else:
                    rows["red"].append({"skill": d.name, "issue": f"断链：scripts/{ref} 全库都不存在"})

            for ref in sorted(set(EXT_REF.findall(text))):
                p = Path.home() / ".workbuddy" / "skills"
                optional = (d.name, ref) in OPTIONAL_REFS
                rows["external"].append({
                    "skill": d.name,
                    "issue": f"依赖外部宿主脚本 {ref}",
                    "hint": str(p),
                    "optional": optional,
                })

            if declared is not None:
                mds = [f] + sorted((d / "references").rglob("*.md")) if (d / "references").is_dir() else [f]
                for md in mds:
                    for ln_no, ln in enumerate(md.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                        if any(k in ln for k in ("历史", "扩到", "旧版", "此前")):   # 校准记录/沿革句不算现行口径
                            continue
                        for cm in PRECHECK_CLAIM_RX.finditer(ln):
                            if int(cm.group(1)) != declared:
                                rows["red"].append({"skill": d.name, "issue": f"预检项数口径漂移：{md.name}:{ln_no} 写 {cm.group(1)} 项，precheck.py 现为 {declared} 道"})

            rows["ok"].append(d.name)
    return {"skills": len(rows["ok"]), "red": rows["red"], "warn": rows["warn"], "external": rows["external"]}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="skill_lint", description="技能完整性机检")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)

    r = lint()
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=2))
        return 0

    print(f"技能 {r['skills']} 个：红 {len(r['red'])} / 黄 {len(r['warn'])} / 外部依赖 {len(r['external'])}")
    for x in r["red"]:
        print(f"  RED   {x['skill']:26} {x['issue']}")
    for x in r["warn"]:
        print(f"  WARN  {x['skill']:26} {x['issue']}")
    for x in r["external"]:
        disposition = "可选，缺失时跳过" if x.get("optional") else "必需，缺失时该步骤会失败"
        print(f"  EXT   {x['skill']:26} {x['issue']}（{disposition}）")
    if a.check:
        msg = "结论：无红项" if not r["red"] else "结论：%d 个红项" % len(r["red"])
        print("  " + msg)
        return 1 if r["red"] else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
