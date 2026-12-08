# -*- coding: utf-8 -*-
"""hardcode_scan.py — 工作区绝对路径硬编码扫描（2026-12-02 立）

目的：路径统一到 agent_paths.py / agent-company.json 后，防止新脚本再把发起机绝对路径写死。
扫描范围：Agent本体 / 公司包 / 手艺包 的代码与配置（.md 默认跳过，历史文档不追溯）。
白名单：迁移/部署工具自身、配置文件（值本身就是绝对路径）、参数快照、发布规则。
允许：Chrome/Windows 标准安装路径（C:\\Program Files、C:\\Windows）。

用法：
  python hardcode_scan.py [--json] [--include-md] [--quiet]
exit 0=无硬编码；exit 1=有命中（逐条打印 file:line:match）。
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

PACK_ROOT = Path(__file__).resolve().parents[2]      # tools → Agent本体 → agentqa_test
SCAN_ROOTS = [PACK_ROOT / "Agent本体", PACK_ROOT / "公司包", PACK_ROOT / "手艺包"]
EXTS = {".py", ".js", ".cjs", ".mjs", ".ps1", ".psm1", ".sh", ".bat", ".cmd", ".json"}
MD_EXT = ".md"
SKIP_DIRS = {
    "node_modules", "__pycache__", ".git", "dist", "_git归档", "out",
    "logs", "shots", "netlog", "apicap", "downloads", ".playwright-cli",
    "vendor", "legacy", "private-reference",
}
SKIP_PREFIX = ("_backup_", "_migrate_backup_", ".chrome-cdp")
# pw_layered 里按轮次命名的执行脚本=历史执行证据（非核心引擎）；核心库 pp_exec_lib/pp_datagen/cdp_pool 等仍扫
PW_ARTIFACT = re.compile(r"^(?:pp_exec_r|pp_exec_ui|pp_agent190|settle_r|pp_imp_|explore_|pp_probe_)", re.I)
# 迁移/部署工具自身（按设计含发起机根串）与配置文件（值=绝对路径）
WHITELIST = {
    "Agent本体/tools/migrate_paths.py",
    "Agent本体/tools/package_views.py",
    "Agent本体/tools/deploy_colleague.py",
    "Agent本体/tools/hardcode_scan.py",
    "公司包/agent-company.json",
    "公司包/param_snapshot.json",
    "公司包/publish_rules.json",
    # 2026-12-08 逐条核实：以下均为治理工具自身默认值/夹具/路径真相源，非业务脚本硬编码；
    # 这些文件后续新增绝对路径仍需人工复核，勿把白名单当免检。
    "Agent本体/gate/core.py",                 # deny 夹具里的示例路径
    "Agent本体/tools/check_encoding.py",      # 白名单清单路径
    "Agent本体/tools/cleanup_archive.py",     # 归档登记默认根
    "Agent本体/tools/gen_inventory.py",       # 端口注册表默认根
    "Agent本体/tools/gen_req_index.py",       # 蓝湖清单默认根
    "Agent本体/tools/h1_calibration.py",      # 默认工作区根
    "Agent本体/tools/metrics_quality.py",     # 指纹自检的自身路径
    "Agent本体/tools/port_lint.py",           # 端口基线默认根
    "Agent本体/tools/verify_copies.py",       # 副本角色默认路径
}
WIN_PATH = re.compile(r"(?<![A-Za-z0-9_])[A-Za-z]:[\\/][^\s\"'`<>|，。；：）\)\]\}]*")
MAC_HOME = re.compile(r"(?<![\w])/Users/[^/\s\"'`<>|]+/")
ALLOW_STD = re.compile(r"^[A-Za-z]:[\\/](?:Program|Windows)(?:[\\/ ]|$)", re.I)
ALLOW_MAC = re.compile(r"^/Users/(?:x|X|user|username|yourname)/")


def _is_junction(p):
    try:
        st = os.stat(p)
        return bool(getattr(st, "st_file_attributes", 0) & 0x400)  # FILE_ATTRIBUTE_REPARSE_POINT
    except OSError:
        return False


def iter_files(include_md=False):
    for root in SCAN_ROOTS:
        if not root.is_dir():
            continue
        for dp, dn, fn in os.walk(root):
            dn[:] = [d for d in dn if d not in SKIP_DIRS and not d.startswith(SKIP_PREFIX)
                     and not _is_junction(Path(dp) / d)]
            for f in fn:
                p = Path(dp) / f
                if p.suffix.lower() not in EXTS and not (include_md and p.suffix.lower() == MD_EXT):
                    continue
                try:
                    rel = p.relative_to(PACK_ROOT).as_posix()
                except ValueError:
                    rel = p.as_posix()
                if rel in WHITELIST:
                    continue
                if "/pw_layered/" in rel and PW_ARTIFACT.match(f):
                    continue
                yield p, rel


def scan(include_md=False):
    hits = []
    for p, rel in iter_files(include_md=include_md):
        try:
            lines = p.read_text(encoding="utf-8", errors="ignore").splitlines()
        except OSError:
            continue
        for no, line in enumerate(lines, 1):
            if "hardcode-ok" in line:
                continue
            for m in WIN_PATH.finditer(line):
                s = m.group(0)
                if ALLOW_STD.match(s) or len(s.rstrip("\\/")) <= 2:
                    continue
                hits.append({"file": rel, "line": no, "match": s, "kind": "win"})
            for m in MAC_HOME.finditer(line):
                s = m.group(0)
                if ALLOW_MAC.match(s):
                    continue
                hits.append({"file": rel, "line": no, "match": s, "kind": "mac"})
    return hits


def main():
    ap = argparse.ArgumentParser(description="工作区绝对路径硬编码扫描")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--include-md", action="store_true", help="连 .md 一起扫（历史文档会有大量命中）")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()
    hits = scan(include_md=a.include_md)
    if a.json:
        print(json.dumps(hits, ensure_ascii=False, indent=2))
    elif hits:
        for h in hits:
            print(f"{h['file']}:{h['line']}: {h['match']}")
        print(f"\n[红] 共 {len(hits)} 处绝对路径硬编码（白名单外）")
    elif not a.quiet:
        print("[OK] 未发现白名单外的绝对路径硬编码")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
