# -*- coding: utf-8 -*-
"""WorkBuddy 技能路由基线与现场配置对账（2026-12-09 立）。

基线来源：Agent本体/宿主适配/WorkBuddy技能路由基线_v1.json
现场来源：~/.workbuddy/settings.json（可用 WORKBUDDY_SETTINGS 或 --settings 覆盖）

用法：
  python workbuddy_routing_check.py --check
  python workbuddy_routing_check.py --fix
  python workbuddy_routing_check.py --json
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from datetime import datetime
from pathlib import Path

BODY = Path(__file__).resolve().parents[1]
PACK = BODY.parent
BASELINE = BODY / "宿主适配" / "WorkBuddy技能路由基线_v1.json"
DEFAULT_SETTINGS = Path(
    os.environ.get("WORKBUDDY_SETTINGS", str(Path.home() / ".workbuddy" / "settings.json"))
)
MANUAL_VALUE = "user-invocable-only"


def _load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def _local_skills() -> set[str]:
    names = set()
    for root in (BODY / "skills", PACK / "公司包" / "skills"):
        if root.is_dir():
            names.update(p.name for p in root.iterdir() if p.is_dir())
    return names


def _baseline() -> tuple[dict, list[str], list[str]]:
    data = _load_json(BASELINE)
    auto = list(data.get("auto_invocable") or [])
    manual = list(data.get("manual_only") or [])
    return data, auto, manual


def inspect(settings_path: Path) -> dict:
    data, auto, manual = _baseline()
    expected_auto = set(auto)
    expected_manual = set(manual)
    managed = expected_auto | expected_manual
    if expected_auto & expected_manual:
        overlap = sorted(expected_auto & expected_manual)
        return {"status": "red", "settings": str(settings_path), "issues": [
            f"基线自身冲突：同一技能同时为自动和手动：{', '.join(overlap)}"
        ]}

    local = _local_skills()
    missing = sorted(managed - local)
    unclassified = sorted(local - managed)
    if missing or unclassified:
        issues = []
        if missing:
            issues.append(f"基线登记但本机技能目录缺失：{', '.join(missing)}")
        if unclassified:
            issues.append(f"本机技能未纳入路由基线：{', '.join(unclassified)}")
        return {"status": "red", "settings": str(settings_path), "issues": issues}

    if not settings_path.is_file():
        return {
            "status": "skip",
            "settings": str(settings_path),
            "message": "未检测到 WorkBuddy settings.json，跳过现场路由检查",
            "auto": len(auto),
            "manual": len(manual),
        }

    config = _load_json(settings_path)
    overrides = config.get("skillOverrides")
    if not isinstance(overrides, dict):
        return {
            "status": "red",
            "settings": str(settings_path),
            "issues": ["settings.json 缺少对象类型 skillOverrides"],
        }

    issues = []
    for name in sorted(expected_auto):
        actual = overrides.get(name)
        if actual is not None:
            issues.append(f"{name}: 应为自动调用，当前为 {actual!r}")
    for name in sorted(expected_manual):
        actual = overrides.get(name)
        if actual != MANUAL_VALUE:
            issues.append(f"{name}: 应为 {MANUAL_VALUE!r}，当前为 {actual!r}")

    return {
        "status": "red" if issues else "ok",
        "settings": str(settings_path),
        "baseline_version": data.get("version"),
        "auto": len(auto),
        "manual": len(manual),
        "managed": len(managed),
        "skill_overrides": len(overrides),
        "issues": issues,
    }


def repair(settings_path: Path) -> dict:
    result = inspect(settings_path)
    if result["status"] == "skip":
        return result
    if result["status"] == "red" and any(
        issue.startswith(("基线自身冲突", "基线登记", "本机技能未纳入"))
        for issue in result.get("issues", [])
    ):
        return result

    data, auto, manual = _baseline()
    config = _load_json(settings_path)
    overrides = config.get("skillOverrides")
    if not isinstance(overrides, dict):
        raise ValueError("settings.json 缺少对象类型 skillOverrides")

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = settings_path.with_name(f"{settings_path.name}.bak_routing_{stamp}")
    shutil.copy2(settings_path, backup)

    for name in auto:
        overrides.pop(name, None)
    for name in manual:
        overrides[name] = MANUAL_VALUE

    config["skillOverrides"] = overrides
    settings_path.write_text(
        json.dumps(config, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    checked = inspect(settings_path)
    checked["backup"] = str(backup)
    checked["baseline_version"] = data.get("version")
    return checked


def _print(result: dict) -> None:
    status = result["status"].upper()
    print(f"WorkBuddy 路由 {status}  {result['settings']}")
    if result["status"] == "skip":
        print(f"  {result['message']}")
        return
    if "managed" in result:
        print(
            f"  基线：自动 {result['auto']} / 手动 {result['manual']} / "
            f"托管 {result['managed']}；settings 覆盖项 {result['skill_overrides']}"
        )
    if result.get("backup"):
        print(f"  已备份：{result['backup']}")
    for issue in result.get("issues", []):
        print(f"  - {issue}")
    if result["status"] == "ok":
        print("  结论：核心流程自动路由、敏感操作显式调用")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="workbuddy_routing_check", description="WorkBuddy 技能路由基线检查/修复")
    ap.add_argument("--settings", type=Path, default=DEFAULT_SETTINGS)
    ap.add_argument("--fix", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args(argv)

    try:
        result = repair(a.settings) if a.fix else inspect(a.settings)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        result = {
            "status": "red",
            "settings": str(a.settings),
            "issues": [f"{type(exc).__name__}: {exc}"],
        }

    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        _print(result)
    return 0 if result["status"] in ("ok", "skip") else 1


if __name__ == "__main__":
    sys.exit(main())
