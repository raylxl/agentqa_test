# -*- coding: utf-8 -*-
"""qa_gate 入口：`python Agent本体/tools/qa_gate.py check|hook|list`"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from gate.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
