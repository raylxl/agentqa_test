# -*- coding: utf-8 -*-
"""check_encoding.py — 文本文件编码体检（P2-2 / 方案工作流 G(P2-x)）

扫描工作区文本文件，找 **不能按 UTF-8 解码** 的文件，按白名单放行（二进制/证书/历史抓包）。

- 白名单写在 `公司包\\tests\\encoding_whitelist.json`（可缺省）；命中即 OK 且注明理由；
- `--check`：有非白名单失败即 exit 1；
- `--write-whitelist`：把当前失败项写成白名单骨架（**只写路径+占位理由，理由必须人工补**）。

不修改任何被扫文件。

用法：
  python check_encoding.py              # 体检并打印
  python check_encoding.py --check      # 红即 exit 1
  python check_encoding.py --json
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agent_paths  # noqa: E402

SKIP_DIRS = {".git", "node_modules", "__pycache__", "dist", "_mig", "_归档区", "_git归档",
             ".playwright-cli", "venv", ".venv"}
SKIP_DIR_PREFIX = ("_backup", ".chrome-", ".headless", "profile", "browser", ".ego-cdp")
# 2026-12-16：部分 Chrome profile 目录名是 "testerZCodetest.chrome-cdp-9340"（不以 .chrome-cdp 开头），用子串兜底
SKIP_SUFFIX = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".rar",
               ".7z", ".exe", ".dll", ".pyd", ".so", ".pack", ".idx", ".jar", ".xlsx",
               ".xls", ".docx", ".pptx", ".mp4", ".woff", ".woff2", ".ttf", ".eot",
               ".pyc", ".pyo", ".bin", ".sqlite", ".db", ".binarypb", ".store", ".pma"}
WHITELIST = Path("D:/tester/ZCodetest/agentqa_test/公司包/tests/encoding_whitelist.json")


def _check_text_file(root: Path, p: Path) -> dict | None:
    try:
        st = p.stat()
        if st.st_size > 20 * 1024 * 1024:
            return None
        raw = p.read_bytes()
        if b"\x00" in raw[:8192]:      # 内容含 NUL = 二进制，不属"文本编码"问题
            return None
        raw.decode("utf-8")
    except UnicodeDecodeError as e:
        return {"file": str(p), "rel": str(p.relative_to(root)).replace("\\", "/"),
                "byte": f"0x{e.object[e.start]:02x}", "pos": e.start}
    except (OSError, PermissionError):
        return None
    return None


def scan(root: Path) -> list[dict]:
    from concurrent.futures import ThreadPoolExecutor
    files: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames
                       if d not in SKIP_DIRS and not d.startswith(SKIP_DIR_PREFIX) and ".chrome-cdp" not in d]
        for fn in filenames:
            p = Path(dirpath) / fn
            if p.suffix.lower() in SKIP_SUFFIX:
                continue
            files.append(p)
    bad: list[dict] = []
    workers = min(16, max(4, (os.cpu_count() or 4) * 2))
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for r in ex.map(lambda p: _check_text_file(root, p), files, chunksize=64):
            if r is not None:
                bad.append(r)
    return bad


def scan_ps1_bom(root: Path) -> list[dict]:
    """PowerShell 5.1 陷阱：.ps1 含非 ASCII 但无 UTF-8 BOM 时，powershell.exe 会按 ANSI 读 → 中文乱码/语法错。

    今天已两次踩到（批量改脚本后 BOM 丢失，`-Visual` 直接起不来）。含中文的 .ps1 必须有 BOM。
    """
    bad = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames
                       if d not in SKIP_DIRS and not d.startswith(SKIP_DIR_PREFIX) and ".chrome-cdp" not in d]
        for fn in filenames:
            if not fn.lower().endswith(".ps1"):
                continue
            p = Path(dirpath) / fn
            try:
                raw = p.read_bytes()
            except OSError:
                continue
            if raw.startswith(b"\xef\xbb\xbf"):
                continue
            try:
                raw.decode("ascii")
            except UnicodeDecodeError:
                bad.append({"file": str(p.relative_to(root)).replace("\\", "/"),
                            "why": "含非 ASCII 但无 UTF-8 BOM（PS 5.1 会乱码/语法错）"})
    return bad


def load_whitelist() -> dict:
    if WHITELIST.is_file():
        try:
            return json.loads(WHITELIST.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="check_encoding", description="文本编码体检")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--write-whitelist", action="store_true")
    ap.add_argument("--root", default=None)
    a = ap.parse_args(argv)

    root = Path(a.root) if a.root else agent_paths.workspace_root()
    bad = scan(root)
    wl = load_whitelist()

    if a.write_whitelist:
        WHITELIST.parent.mkdir(parents=True, exist_ok=True)
        suggested = {b["rel"]: "待补理由（二进制/证书/历史抓包？）" for b in bad}
        WHITELIST.write_text(json.dumps(suggested, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"[write] {WHITELIST}（{len(suggested)} 条，理由需人工补）")
        return 0

    rows = []
    for b in bad:
        ok = b["rel"] in wl
        rows.append({**b, "whitelisted": ok, "reason": wl.get(b["rel"], "")})

    if a.json:
        print(json.dumps({"root": str(root), "scanned_bad": len(rows),
                          "whitelisted": sum(1 for r in rows if r["whitelisted"]),
                          "rows": rows}, ensure_ascii=False, indent=2))
        return 0

    print(f"扫描根：{root}")
    print(f"非 UTF-8 文件：{len(rows)}（白名单 {sum(1 for r in rows if r['whitelisted'])}）")
    for r in rows:
        tag = "OK " if r["whitelisted"] else "RED"
        print(f"  {tag}  {r['rel']}  byte={r['byte']} pos={r['pos']}  {r['reason']}")
    reds = [r for r in rows if not r["whitelisted"]]
    bom_bad = scan_ps1_bom(root)
    if bom_bad:
        print(f"\n.ps1 BOM 检查：{len(bom_bad)} 个含中文但无 BOM")
        for b in bom_bad[:20]:
            print(f"  RED  {b['file']}  {b['why']}")
        reds = reds + bom_bad
    if a.check:
        print(f"  {'结论：仅剩白名单文件' if not reds else f'结论：{len(reds)} 个未登记'}")
        return 1 if reds else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
