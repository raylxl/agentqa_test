# -*- coding: utf-8 -*-
from .base import Capability, HostAdapter
from .claude import ClaudeAdapter
from .dsh import DshAdapter
from .opencode import OpenCodeAdapter
from .soft import CodeBuddyAdapter, CodexAdapter, WorkBuddyAdapter
from .zcode import ZCodeAdapter

__all__ = ["Capability", "HostAdapter", "all_adapters"]


def all_adapters() -> list[HostAdapter]:
    return [ZCodeAdapter(), ClaudeAdapter(), WorkBuddyAdapter(),
            CodexAdapter(), CodeBuddyAdapter(), DshAdapter(), OpenCodeAdapter()]
