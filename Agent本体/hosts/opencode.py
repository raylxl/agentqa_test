# -*- coding: utf-8 -*-
"""OpenCode 宿主适配器。

能力事实（2026-12-15 真机实测，opencode v2.5.1）：
  - 技能：OpenCode 自动发现 `~/.claude/skills`、`~/.agents/skills`（兼容源，尊重 `CLAUDE_CONFIG_DIR`）
    与 `~/.config/opencode/skills`。rewire 已把技能联接到 Claude 配置目录的 skills，故本宿主
    **不需要额外的技能联接位**，skills 能力按兼容源是否存在判定。
  - 闸门：OpenCode 插件 `tool.execute.before` 抛错即可中止该次工具调用（已实测），
    插件目录放 `~/.config/opencode/plugins/<name>/` 自动加载（无需改 opencode.json）。
    故 hooks 能力按插件联接位是否存在判定，档位 native。
"""
import os
from pathlib import Path

from .base import Capability, HostAdapter


class OpenCodeAdapter(HostAdapter):
    name = "opencode"

    def _home(self) -> Path:
        xdg = os.environ.get("XDG_CONFIG_HOME")
        base = Path(xdg).expanduser() if xdg else Path.home() / ".config"
        return Path(os.environ.get("OPENCODE_CONFIG_DIR") or (base / "opencode")).expanduser()

    def _compat_skills(self) -> Path | None:
        claude = Path(os.environ.get("CLAUDE_CONFIG_DIR") or os.environ.get("CLAUDE_HOME")
                      or (Path.home() / ".claude")).expanduser() / "skills"
        for d in (claude, Path.home() / ".agents" / "skills"):
            if d.is_dir():
                return d
        return None

    def detect(self) -> bool:
        return self._home().is_dir()

    def skills_dir(self) -> Path | None:
        own = self._home() / "skills"
        return own if own.is_dir() else self._compat_skills()

    def capabilities(self) -> Capability:
        hooks = (self._home() / "plugins" / "agentqa-gate").exists()
        return Capability(skills=self.skills_dir() is not None, hooks=hooks, kind="native")

    def install_hooks(self, dry_run: bool = True) -> list[str]:
        return [
            "opencode: 插件位 ~/.config/opencode/plugins/agentqa-gate → Agent本体/hosts/opencode_plugin",
            "  由 rewire.py --repair --auto 建联接；插件在 tool.execute.before 调 qa_gate.py，拦截即抛错",
        ]
