# -*- coding: utf-8 -*-
"""宿主适配器基类：宿主只做"接线"，判定一律交给 gate/core。"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path


@dataclass
class Capability:
    """能力档位。

    kind:
      native    —— 技能 + 自动闸都可用（ZCode / OpenCode）
      pending   —— 有 hook 面但未启用/未验收（Claude Code）
      soft-gate —— 只能装技能，闸门靠 qa_gate.py 手跑（WorkBuddy/Codex/CodeBuddy）
      probe     —— 结构未知，先探测，不强行接线（DSH）
    """
    skills: bool
    hooks: bool
    kind: str


class HostAdapter:
    name: str = ""

    def detect(self) -> bool:
        raise NotImplementedError

    def skills_dir(self) -> Path | None:
        return None

    def capabilities(self) -> Capability:
        return Capability(skills=False, hooks=False, kind="probe")

    def install_hooks(self, dry_run: bool = True) -> list[str]:
        """默认不写任何配置；返回给用户看的说明行。"""
        return [f"{self.name}: 无 hook 插槽，使用 qa_gate.py 软闸"]
