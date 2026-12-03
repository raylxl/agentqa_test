# -*- coding: utf-8 -*-
"""DSH（DeepSeek Harness）适配器 —— 探测优先，不假装能接线（P0-2）。

为什么不做"真接线"（2026-12-03 复核后的结论）：
- DSH 的技能/工具面是 **bundle（cordis 插件包）**，不是 `skills/*.md` 目录约定；
- 安装/启用 bundle 属 `plugin_manager` 动作，需要显式授权，不能由 rewire 顺手写；
- 因此本适配器只做三件事：探测、报能力档、给出**可执行的接线方案**，闸门侧统一走
  `tools/qa_gate.py`（check/hook/list/selftest）——那是宿主无关的。

探测点：
  $DSH_HOME 或 ~/.dsh
    ├─ profiles/<name>/package.json   → 读 dsh.profile.bundles（判断装了哪些 bundle）
    ├─ profiles/<name>/skills/        → 若未来 DSH 支持目录技能，这里会被认出来
    └─ sessions/ storages/            → 只报数量，不读内容
"""
from __future__ import annotations

import json
import os
from pathlib import Path

from .base import Capability, HostAdapter


class DshAdapter(HostAdapter):
    name = "dsh"

    def _home(self) -> Path:
        return Path(os.environ.get("DSH_HOME") or (Path.home() / ".dsh")).expanduser()

    def profiles(self) -> list[Path]:
        d = self._home() / "profiles"
        return sorted(p for p in d.iterdir() if p.is_dir()) if d.is_dir() else []

    def bundles(self) -> dict[str, list[str]]:
        out = {}
        for prof in self.profiles():
            pkg = prof / "package.json"
            if not pkg.is_file():
                continue
            try:
                data = json.loads(pkg.read_text(encoding="utf-8"))
                out[prof.name] = (data.get("dsh", {}).get("profile", {}) or {}).get("bundles", [])
            except Exception:
                out[prof.name] = []
        return out

    def detect(self) -> bool:
        return self._home().is_dir()

    def skills_dir(self) -> Path | None:
        for d in [self._home() / "skills", *[p / "skills" for p in self.profiles()]]:
            if d.is_dir():
                return d
        return None

    def capabilities(self) -> Capability:
        # 只有真的存在目录技能位才算"技能可用"；bundle 提供的技能不走这个口
        return Capability(skills=self.skills_dir() is not None, hooks=False, kind="probe")

    def install_hooks(self, dry_run: bool = True) -> list[str]:
        return [
            "dsh: 无 hooks 插槽；闸门用 `python Agent本体/tools/qa_gate.py check|hook|selftest`（宿主无关）",
            "dsh: 要让 17 个技能在本宿主可用，需把 Agent本体/skills 打成 bundle 并在 profile 的 "
            "dsh.profile.bundles 里启用（属 plugin_manager 动作，需显式授权）；本适配器不自动改 profile",
        ]

    def report(self) -> dict:
        sessions = self._home() / "sessions"
        return {
            "home": str(self._home()),
            "profiles": [p.name for p in self.profiles()],
            "bundles": self.bundles(),
            "skills_dir": str(self.skills_dir()) if self.skills_dir() else None,
            "sessions": len(list(sessions.glob("*"))) if sessions.is_dir() else 0,
        }
