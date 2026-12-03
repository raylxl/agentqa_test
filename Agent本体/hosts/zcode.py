# -*- coding: utf-8 -*-
import os
from pathlib import Path

from .base import Capability, HostAdapter


class ZCodeAdapter(HostAdapter):
    name = "zcode"

    def _home(self) -> Path:
        return Path(os.environ.get("ZCODE_HOME") or (Path.home() / ".zcode")).expanduser()

    def detect(self) -> bool:
        return self._home().is_dir()

    def skills_dir(self) -> Path | None:
        d = self._home() / "skills"
        return d if d.is_dir() else None

    def capabilities(self) -> Capability:
        cfg = self._home() / "cli" / "config.json"
        hooks = False
        if cfg.exists():
            try:
                import json
                data = json.loads(cfg.read_text(encoding="utf-8-sig"))
                hooks = bool((data.get("hooks") or {}).get("enabled"))
            except Exception:
                hooks = False
        return Capability(skills=self.skills_dir() is not None, hooks=hooks, kind="native")

    def install_hooks(self, dry_run: bool = True) -> list[str]:
        return ["zcode: hooks 由 rewire.py 统一注册（勿手写，避免与 rewire 争抢同一份 config.json）"]
