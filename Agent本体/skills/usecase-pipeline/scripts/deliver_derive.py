# -*- coding: utf-8 -*-
"""deliver_derive.py — XMind/Excel 派生件一键生成（v1 2026-12-15）

把 07_新标准工具链的三步纪律收成一个入口：读册契约机检 → XMind 生成/结构验证/数据终验
→ Excel 生成（三步内置）。只做"用户指令后执行"，不自动跑；失败即停，不跳步。

用法：
  python deliver_derive.py --md <成册.md> [--outdir <输出目录>] [--only xmind|xlsx] [--dry-run] [--selftest]
退出码：0=全过；1=任一步失败；2=输入错误。
"""
import argparse
import io
import os
import subprocess
import sys

TOOL_DIR = r"D:/tester/ZCodetest/MD转XMind生成工具集/07_新标准工具链"
LINT = r"D:/tester/ZCodetest/.zcode/skills/usecase-generator/scripts/md_casebook_lint.py"
GEN = os.path.join(TOOL_DIR, "xmind_unified_generator_v2.py")
VAL = os.path.join(TOOL_DIR, "xmind_format_validator_v2.py")
CMP = os.path.join(TOOL_DIR, "compare_md_xmind_v2.py")
XLSX = os.path.join(TOOL_DIR, "md2xlsx_v1.py")


def run(name, cmd, dry):
    if dry:
        print("[DRY] %s：%s" % (name, " ".join(cmd)))
        return 0, "[DRY]"
    p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    out = (p.stdout or "") + (p.stderr or "")
    tail = out.strip().splitlines()[-1] if out.strip() else ""
    print("[%s] %s rc=%d | %s" % ("OK  " if p.returncode == 0 else "FAIL", name, p.returncode, tail[:160]))
    return p.returncode, out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--md")
    ap.add_argument("--outdir")
    ap.add_argument("--only", choices=("xmind", "xlsx"))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        for p in (LINT, GEN, VAL, CMP, XLSX):
            assert os.path.isfile(p), p
        print("[SELFTEST] OK（工具链 5 个脚本存在）")
        return 0
    if not a.md or not os.path.isfile(a.md):
        print("[ERROR] --md 不存在")
        return 2
    md = os.path.abspath(a.md)
    outdir = a.outdir or os.path.dirname(md)
    os.makedirs(outdir, exist_ok=True)
    stem = os.path.splitext(os.path.basename(md))[0]
    base = os.path.join(outdir, stem)
    steps = []
    steps.append(("lint-读册契约", [sys.executable, LINT, md, "--book", "--strict"]))
    if a.only != "xlsx":
        xm = base + ".xmind"
        steps += [
            ("xmind-生成", [sys.executable, GEN, md, xm]),
            ("xmind-结构验证", [sys.executable, VAL, xm, md]),
            ("xmind-数据终验", [sys.executable, CMP, md, xm]),
        ]
    if a.only != "xmind":
        xl = base + ".xlsx"
        steps.append(("xlsx-生成+校验", [sys.executable, XLSX, md, xl]))
    bad = []
    for name, cmd in steps:
        rc, _out = run(name, cmd, a.dry_run)
        if rc != 0:
            bad.append(name)
            break
    print("结论：%s" % ("全绿" if not bad else "失败于 %s" % bad[0]))
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
