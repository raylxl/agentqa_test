# -*- coding: utf-8 -*-
"""无 hooks 插槽的宿主：只装技能，闸门走 qa_gate.py 软闸。"""
from pathlib import Path

from .base import Capability, HostAdapter


class SoftGateAdapter(HostAdapter):
    name = "soft"
    subdir = ""

    def _home(self) -> Path:
        return Path.home() / self.subdir

    def detect(self) -> bool:
        return self._home().is_dir()

    def skills_dir(self) -> Path | None:
        d = self._home() / "skills"
        return d if d.is_dir() else None

    def capabilities(self) -> Capability:
        return Capability(skills=self.skills_dir() is not None, hooks=False, kind="soft-gate")

    def install_hooks(self, dry_run: bool = True) -> list[str]:
        return [f"{self.name}: 无 hooks 插槽 —— 用 `python qa_gate.py check --stage pre --files ...` 代替"]


class WorkBuddyAdapter(SoftGateAdapter):
    name = "workbuddy"
    subdir = ".workbuddy"


class CodexAdapter(SoftGateAdapter):
    name = "codex"
    subdir = ".codex"


class CodeBuddyAdapter(SoftGateAdapter):
    name = "codebuddy"
    subdir = ".codebuddy"
