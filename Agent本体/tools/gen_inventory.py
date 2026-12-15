# -*- coding: utf-8 -*-
"""gen_inventory.py — 技能/hook/端口「口径单源」生成与三方比对（P1-4 / 方案工作流 F）

真源 = **磁盘实况 + 运行时注册**，README 只是被比对的一方：
- 技能：`Agent本体/skills/` 实体目录数 + 联接目标（环境技能物理正本在公司包）；
- hooks：`Agent本体/hooks/*.py`（脚本）与 `~/.zcode/cli/config.json` 的 `hooks.events`（运行时注册）；
- 端口：`jt_chrome/port_registry.json`。

`--check` 三方比对（磁盘 / 运行时 / README），任一不一致 exit 1。典型红例：
磁盘新增 hook 但 README 未回填；运行时少注册一个 hook；README 写的数字与磁盘不符。

用法：
  python gen_inventory.py            # 打印清单
  python gen_inventory.py --json
  python gen_inventory.py --check    # 三方比对，红即 exit 1
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

BODY = Path(__file__).resolve().parents[1]          # Agent本体
PACK = BODY.parent                                   # agentqa_test
HOOKS = BODY / "hooks"
SKILLS = BODY / "skills"
sys.path.insert(0, str(BODY))

# 口径句的真源 = 磁盘实况（collect()），README 只是被比对的一方。
# 2026-12-08 修：原 EXPECT 常量既未被引用、又保留旧数字，已删除，避免第二次漂移。


def is_junction(p: Path) -> bool:
    try:
        if sys.platform == "win32":
            return bool(os.lstat(p).st_file_attributes & 0x400)
        return p.is_symlink()
    except (OSError, AttributeError):
        return False


def runtime_hooks() -> list[str]:
    cfg = Path(os.environ.get("ZCODE_HOME") or (Path.home() / ".zcode")) / "cli" / "config.json"
    if not cfg.is_file():
        return []
    try:
        data = json.loads(cfg.read_text(encoding="utf-8-sig"))
    except Exception:
        return []
    names = []
    for arr in (data.get("hooks", {}).get("events", {}) or {}).values():
        for ev in arr:
            for h in ev.get("hooks", []):
                for p in h.get("args", []):
                    if str(p).lower().endswith(".py"):
                        names.append(Path(p).stem)
    return sorted(set(names))


def collect() -> dict:
    from gate.core import DEFERRED_HOOKS as DEFERRED  # noqa: E402
    from gate.core import HOOKS as REGISTRY  # noqa: E402

    skill_dirs = [d for d in SKILLS.iterdir() if d.is_dir()]
    env_skills = [d for d in skill_dirs if is_junction(d)]
    flow_skills = [d for d in skill_dirs if not is_junction(d)]

    disk_hooks = sorted(p.stem for p in HOOKS.glob("*.py") if p.name != "_company_profile.py")
    helper = [p.stem for p in HOOKS.glob("*.py") if p.name == "_company_profile.py"]
    rt = runtime_hooks()

    reg_gate = sorted(n for n, s in REGISTRY.items() if s["role"] == "gate")
    reg_trace = sorted(n for n, s in REGISTRY.items() if s["role"] == "trace")

    ports = {}
    reg_json = Path(os.environ.get("JT_CHROME") or "") if os.environ.get("JT_CHROME") else None
    cand = [reg_json / "port_registry.json"] if reg_json else []
    cand.append(Path("D:/tester/ZCodetest/jt_chrome/port_registry.json"))
    for c in cand:
        if c and c.is_file():
            try:
                ports = json.loads(c.read_text(encoding="utf-8")).get("ports", {})
                break
            except Exception:
                pass

    return {
        "技能": {
            "目录合计": len(skill_dirs),
            "流程技能（实体）": len(flow_skills),
            "环境技能（联接到公司包）": len(env_skills),
            "清单": sorted(d.name for d in skill_dirs),
        },
        "hooks": {
            "磁盘脚本": disk_hooks,
            "辅助模块": helper,
            "运行时注册": rt,
            "注册表投入判定": reg_gate,
            "注册表只记账": reg_trace,
            "待放开": sorted(DEFERRED),
            "道数": {"闸": len(reg_gate), "记账": len(reg_trace), "合计": len(disk_hooks)},
        },
        "端口": ports,
    }


def check(inv: dict) -> list[str]:
    reds = []
    sk, hk = inv["技能"], inv["hooks"]

    # 1) 磁盘 vs 运行时
    missing = set(hk["磁盘脚本"]) - set(hk["运行时注册"])
    extra = set(hk["运行时注册"]) - set(hk["磁盘脚本"])
    if missing:
        reds.append(f"磁盘有但运行时未注册：{sorted(missing)}")
    if extra:
        reds.append(f"运行时注册但磁盘无脚本：{sorted(extra)}")

    # 2) 磁盘 vs 注册表（core.DEFERRED_HOOKS 里的属于「有意未注册」，不算漂移）
    reg = set(hk["注册表投入判定"]) | set(hk["注册表只记账"])
    pending = set(hk.get("待放开") or ())
    unreg = set(hk["磁盘脚本"]) - reg - pending
    if unreg or (reg - set(hk["磁盘脚本"])) or (pending - set(hk["磁盘脚本"])):
        reds.append(f"gate 注册表({len(reg)}｜待放开{len(pending)}) 与磁盘脚本({len(hk['磁盘脚本'])}) 不一致："
                    f"仅注册表={sorted(reg - set(hk['磁盘脚本']))} 仅磁盘未登记={sorted(unreg)} "
                    f"待放开却没脚本={sorted(pending - set(hk['磁盘脚本']))}")

    # 3) README 口径
    subs = {
        "README.md": {
            "17 个技能目录": f"{sk['目录合计']} 个技能目录",
            "14 个流程技能": f"{sk['流程技能（实体）']} 个流程技能",
            "3 个环境技能联接": f"{sk['环境技能（联接到公司包）']} 个环境技能联接",
            "8 个 hook": f"{hk['道数']['合计']} 个 hook",
        },
        "Agent本体/README.md": {
            "14 个实体技能": f"{sk['流程技能（实体）']} 个实体技能",
            "8 个钩子": f"{hk['道数']['合计']} 个钩子",
        },
    }
    for rel, mapping in subs.items():
        f = PACK / rel
        if not f.is_file():
            reds.append(f"README 缺失：{rel}")
            continue
        txt = f.read_text(encoding="utf-8", errors="replace")
        for old, new in mapping.items():
            if old == new:
                continue
            if old in txt:
                reds.append(f"{rel} 仍是旧口径「{old}」，应为「{new}」")
                continue
            if new in txt:
                continue
            reds.append(f"{rel} 找不到口径句（期望含「{new}」）")

    # 4) 期望数字自检（防本次盘点自身算错）
    if sk["目录合计"] != sk["流程技能（实体）"] + sk["环境技能（联接到公司包）"]:
        reds.append("技能分类数不自洽：合计 ≠ 流程 + 环境")
    if hk["道数"]["合计"] != len(hk["磁盘脚本"]):
        reds.append("hook 合计 ≠ 磁盘脚本数")
    return reds


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="gen_inventory", description="技能/hook/端口口径单源")
    ap.add_argument("--check", action="store_true", help="三方比对（磁盘/运行时/README）")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)

    inv = collect()
    if a.json:
        print(json.dumps(inv, ensure_ascii=False, indent=2))
        return 0

    sk, hk = inv["技能"], inv["hooks"]
    print("技能")
    print(f"  目录合计 {sk['目录合计']} = 流程（实体）{sk['流程技能（实体）']} + 环境联接 {sk['环境技能（联接到公司包）']}")
    print(f"  {', '.join(sk['清单'])}")
    print("\nhooks")
    print(f"  磁盘脚本 {len(hk['磁盘脚本'])}（{', '.join(hk['磁盘脚本'])}）")
    print(f"  辅助模块 {hk['辅助模块'] or '无'}")
    print(f"  运行时注册 {len(hk['运行时注册'])}：{', '.join(hk['运行时注册'])}")
    print(f"  道数：闸 {hk['道数']['闸']} / 记账 {hk['道数']['记账']} / 合计 {hk['道数']['合计']}")
    print("\n端口（registry）")
    for port, meta in sorted(inv["端口"].items(), key=lambda x: x[0]):
        print(f"  {port}  {meta.get('purpose','')[:38]:40} {meta.get('owner','')}")

    if a.check:
        reds = check(inv)
        print("\n三方比对")
        for r in reds:
            print(f"  RED  {r}")
        print(f"  {'结论：一致' if not reds else f'结论：{len(reds)} 处不一致'}")
        return 1 if reds else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
