# -*- coding: utf-8 -*-
import os
from pathlib import Path

from .base import Capability, HostAdapter


class ClaudeAdapter(HostAdapter):
    name = "claude"

    def _home(self) -> Path:
        for k in ("CLAUDE_CONFIG_DIR", "CLAUDE_HOME"):
            v = os.environ.get(k)
            if v:
                return Path(v).expanduser()
        return Path.home() / ".claude"

    def detect(self) -> bool:
        return self._home().is_dir()

    def skills_dir(self) -> Path | None:
        d = self._home() / "skills"
        return d if d.is_dir() else None

    def capabilities(self) -> Capability:
        has_settings = (self._home() / "settings.json").exists()
        hooks = has_settings and (self._home() / "skills").is_dir()
        return Capability(skills=self.skills_dir() is not None, hooks=hooks,
                          kind="native" if hooks else "pending")

    def install_hooks(self, dry_run: bool = True) -> list[str]:
        if (self._home() / "settings.json").exists():
            return ["claude: settings.json 已存在，由 rewire 的 ensure_claude_hooks 幂等写入（备份先行）"]
        return ["claude: 未装 Claude Code 或 settings.json 不存在 —— 属真机首验项，暂不写入"]
