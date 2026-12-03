# -*- coding: utf-8 -*-
"""DSH（DeepSeek Harness）：结构与本仓不同，只探测、不强行接线。"""
from pathlib import Path

from .base import Capability, HostAdapter


class DshAdapter(HostAdapter):
    name = "dsh"

    def _home(self) -> Path:
        return Path.home() / ".dsh"

    def detect(self) -> bool:
        return self._home().is_dir()

    def skills_dir(self) -> Path | None:
        for cand in ("skills", "plugins", "bundles"):
            d = self._home() / cand
            if d.is_dir():
                return d
        return None

    def capabilities(self) -> Capability:
        return Capability(skills=self.skills_dir() is not None, hooks=False, kind="probe")

    def install_hooks(self, dry_run: bool = True) -> list[str]:
        return ["dsh: 未发现 skills/hooks 契约 —— 先按 probe 处理，闸门用 qa_gate.py 手跑"]
