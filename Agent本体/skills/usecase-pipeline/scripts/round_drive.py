# -*- coding: utf-8 -*-
"""round_drive.py — 质疑轮次推进器（v1 2026-12-17）

目的：把"轮次推进"从口头约定变成一条命令。编排空转 12:02、闭包复核 20:23、precheck 与
gate_all 前 4 项重复跑，都是靠人记步骤造成的。本脚本只按文件存在与否推进，每一步打一行
「做了什么 / 还缺什么」，不派子代理、不写用例目录以外的东西（除本线目录内的报告）。

推进链（幂等，可反复跑）：
  1 A/B 报告落盘（`_A_rN_last.md` 或 `质疑轮N_门禁A.md`；B 同）→ 缺则停
  2 `_fix_roundN.jsonl`（合成修复清单，带锚点）→ 缺则停
  3 `fix_pack.py` 锚点校验 → `_fix_roundN.md`
  4 `assertion_fix_apply.py` 机械项直接应用 → `_fix_roundN_apply.md`（其余"留给代理"）
  5 打印派发清单与命令（派代理由编排执行，本脚本不启动子代理）
  6 `_fix_rN*.exit` 齐 → `precheck.py` 全量 → `_precheck_roundN.md`
  7 打印闭包复核提示词路径与命令；`_A_rN_closure.exit`/`_B_rN_closure.exit` 齐 → 进入 8
  8 `challenge_focus_gen.py` 出下一轮焦点清单（上轮硬性=0 且非每 3 轮时按 --sample 抽样）

顺手：扫 `_logs_*.txt` 头部 `session id:`，把新会话追加到 `_subagents.jsonl`
（每行 `{"sid","title","round","role","ts"}`；role=A/B/fix/closure）。

用法：
  python -X utf8 round_drive.py --dir "<线目录>" --round 1 [--book "<成册.md>"] [--letters Q]
      [--children-file "<线目录>/_subagents.jsonl"] [--sample 0.1] [--seed 0] [--dry-run]
  python -X utf8 round_drive.py --selftest

计时口径（timeline_mark v1.12）：本脚本打印的 begin/收段命令都不带 `ZCODE_SESSION_ID=` 前缀
（每个会话用自己的 id 打点），收段一律带 `--children-file`，由工具按轮过滤子会话区间。

退出码：0=已尽量推进（含"等下一步"）；1=本轮有步骤失败（红）；2=输入/参数错误。
"""
import argparse
import glob
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import time

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
FIX_PACK = os.path.join(HERE, "fix_pack.py")
APPLY = os.path.join(HERE, "assertion_fix_apply.py")
PRECHECK = os.path.join(HERE, "precheck.py")
FOCUS = os.path.join(HERE, "challenge_focus_gen.py")


def run_cmd(cmd, cwd=None):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8",
                       errors="replace", env={**os.environ, "PYTHONUTF8": "1"})
    return p.returncode, (p.stdout or "") + (p.stderr or "")


def read(p):
    return io.open(p, encoding="utf-8-sig", errors="replace").read()


def last_conclusion(text):
    lines = [x.strip() for x in (text or "").strip().splitlines() if x.strip()]
    for x in reversed(lines):
        if x.startswith("结论"):
            return x
    return lines[-1] if lines else "（无输出）"


def write(p, text):
    io.open(p, "w", encoding="utf-8", newline="\n").write(text)


def newer(a, b):
    """a 存在且不旧于 b（用于幂等跳过）。"""
    return os.path.isfile(a) and (not os.path.isfile(b) or os.path.getmtime(a) >= os.path.getmtime(b))


def report_path(d, role, n):
    for cand in ("_%s_r%d_last.md" % (role, n), "质疑轮%d_门禁%s.md" % (n, role)):
        p = os.path.join(d, cand)
        if os.path.isfile(p):
            return p
    return None


def hard_count(paths):
    n = 0
    for p in paths:
        if not p:
            continue
        for m in re.finditer(r"硬性\s*H\s*[=＝]\s*(\d+)", read(p)):
            n += int(m.group(1))
    return n


def subagent_rows(d, prefix=""):
    """从 `_logs_*.txt` 头部取 session id；文件名判角色。
    prefix 如"优化后·"：与时间线 --round 写法对齐（timeline_mark 按轮过滤子会话）。"""
    rows = []
    for fp in sorted(glob.glob(os.path.join(d, "_logs_*.txt"))):
        bn = os.path.basename(fp)
        body = read(fp)[:2000]
        m = re.search(r"session id:\s*([0-9A-Za-z_\-]+)", body)
        if not m:
            continue
        role = "closure" if "_closure" in bn else ("fix" if bn.startswith("_logs_fix") else
                                                  "A" if bn.startswith("_logs_A") else "B")
        rn = re.search(r"_r(\d+)", bn)
        first = body.strip().splitlines()[0] if body.strip() else bn
        rows.append({"sid": m.group(1), "title": first[:120],
                     "round": (prefix + "质疑轮%d" % int(rn.group(1))) if rn else "", "role": role,
                     "ts": time.strftime("%Y-%m-%dT%H:%M:%S")})
    return rows


def append_subagents(d, dry_run=False, path=None, prefix=""):
    path = path or os.path.join(d, "_subagents.jsonl")
    old = set()
    if os.path.isfile(path):
        for line in read(path).splitlines():
            try:
                old.add(json.loads(line)["sid"])
            except Exception:
                pass
    new = [r for r in subagent_rows(d, prefix) if r["sid"] not in old]
    if new and not dry_run:
        with io.open(path, "a", encoding="utf-8", newline="\n") as f:
            for r in new:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
    return new


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", help="线目录（含 0N_ 分章与质疑报告）")
    ap.add_argument("--round", type=int, help="当前轮次 N")
    ap.add_argument("--round-prefix", default="",
                    help='轮次标签前缀，如 "优化后·"（须与 timeline_mark --round 写法一致；默认空=质疑轮N）')
    ap.add_argument("--book", default="", help="成册路径（precheck 用；缺省找 _book.md）")
    ap.add_argument("--children-file", default="",
                    help="子会话台账（默认 <dir>/_subagents.jsonl；收段命令按此路径带 --children-file）")
    ap.add_argument("--letters", default="Q")
    ap.add_argument("--sample", type=float, default=0.1,
                    help="上轮硬性=0 时的抽样比例（默认 0.1；每 3 轮强制全量）")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true", help="只打印要执行什么，不跑子进程、不写文件")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.dir or not a.round:
        ap.error("--dir 与 --round 必填（或 --selftest）")
    d = os.path.abspath(a.dir)
    if not os.path.isdir(d):
        print("[ERROR] --dir 不存在：%s" % d, file=sys.stderr)
        return 2
    n = a.round
    book = a.book or (os.path.join(d, "_book.md") if os.path.isfile(os.path.join(d, "_book.md")) else "")
    gov = os.path.join(d, "_治理.json")
    jsonl = os.path.join(d, "_fix_round%d.jsonl" % n)
    pack_md = os.path.join(d, "_fix_round%d.md" % n)
    apply_md = os.path.join(d, "_fix_round%d_apply.md" % n)
    tag = "[dry-run] " if a.dry_run else ""

    def do(cmd, out=None):
        if a.dry_run:
            print("%s$ %s" % (tag, " ".join(cmd)))
            return 0, ""
        rc, text = run_cmd(cmd, cwd=d)
        if out and text:
            write(out, text)
        return rc, text

    failed = 0
    ch = a.children_file or os.path.join(d, "_subagents.jsonl")
    new_subs = append_subagents(d, a.dry_run, ch, a.round_prefix)
    if new_subs:
        print("%s[done] 登记子代理会话 %d 个 → %s" % (tag, len(new_subs), os.path.basename(ch)))

    # 1 A/B 报告
    ra, rb = report_path(d, "A", n), report_path(d, "B", n)
    if not (ra and rb):
        print("[todo] 第 %d 轮 A/B 报告未齐（缺 %s）；等工作区子代理交回报告"
              % (n, "、".join(x for x, y in (("A", ra), ("B", rb)) if not y)))
        return 0
    print("[done] A/B 报告已齐：%s、%s（硬性合计 %d）"
          % (os.path.basename(ra), os.path.basename(rb), hard_count([ra, rb])))

    # 2 合成修复清单
    if not os.path.isfile(jsonl):
        print("[todo] 缺 `_fix_round%d.jsonl`：把 A/B 硬性+告警合成带锚点条目"
              "（id/severity/file/tc/snippet/fix；告警须填 disposition）" % n)
        return 0

    # 3 锚点校验（fix_pack 自己写 --out，stdout 不落盘）
    if newer(pack_md, jsonl):
        print("[skip] `_fix_round%d.md` 已比清单新，跳过 fix_pack" % n)
    else:
        rc, _ = do([sys.executable, FIX_PACK, "--pack", jsonl, "--chapter-dir", d,
                    "--out", pack_md])
        if rc == 1:
            print("[FAIL] fix_pack 锚点红：先补锚点再派修复（%s）" % os.path.basename(pack_md))
            return 1
        if rc == 2:
            print("[FAIL] fix_pack 参数错或有未定性告警（--strict-warnings）")
            failed = 1
        else:
            print("%s[done] 锚点全通过 → %s" % (tag, os.path.basename(pack_md)))

    # 4 机械项直接应用
    if newer(apply_md, jsonl):
        print("[skip] `%s` 已比清单新，跳过机械改写" % os.path.basename(apply_md))
    else:
        cmd = [sys.executable, APPLY, "--pack", jsonl, "--chapter-dir", d,
               "--out", apply_md, "--letters", a.letters]
        if book:
            cmd += ["--book", book]
        if os.path.isfile(gov):
            cmd += ["--governance", gov]
        rc, text = do(cmd)
        if not a.dry_run:
            print("[%s] 机械改写：%s" % ("done" if rc == 0 else "FAIL", last_conclusion(text)))
        if rc == 1:
            failed = 1

    # 5 派发（交给编排，本脚本不启动子代理）
    left = 0
    if os.path.isfile(apply_md):
        m = re.search(r"## 留给代理（(\d+)）", read(apply_md))
        left = int(m.group(1)) if m else 0
    print("[todo] 派修复代理：`%s`（按文件分组，>30 项或跨 ≥4 文件拆 2~3 个）"
          "＋`%s` 的「留给代理」%d 条；完成后落 `_fix_r%d*.exit`"
          % (os.path.basename(pack_md), os.path.basename(apply_md), left, n))

    # 6 修复完成后跑一次 precheck（轮内只跑这一次）
    fix_exits = [p for p in glob.glob(os.path.join(d, "_fix_r%d*.exit" % n)) if "_closure" not in p]
    if not fix_exits:
        print("[todo] 修复 `.exit` 未齐，暂不跑 precheck")
        return 1 if failed else 0
    if not any("EXIT=0" in read(x) for x in fix_exits) and not a.dry_run:
        print("[FAIL] 修复退出码非 0：%s" % "、".join(os.path.basename(x) for x in fix_exits))
        failed = 1
    pre_md = os.path.join(d, "_precheck_round%d.md" % n)
    if newer(pre_md, max(fix_exits, key=os.path.getmtime)):
        print("[skip] `%s` 已比修复新，跳过 precheck" % os.path.basename(pre_md))
    elif not book or not os.path.isfile(gov):
        print("[todo] 跑 precheck 需 --book 与 `_治理.json`（当前缺 %s）"
              % ("、".join(x for x, y in (("--book", book and os.path.isfile(book)),
                                          ("_治理.json", os.path.isfile(gov))) if not y)))
    else:
        cmd = [sys.executable, PRECHECK, "--book", book, "--chapter-dir", d,
               "--governance", gov, "--letters", a.letters]
        seed = os.path.join(d, "_coverage_seed.json")
        rules = os.path.join(d, "_assertion_rules.json")
        if os.path.isfile(seed):
            cmd += ["--seed", seed]
        if os.path.isfile(rules):
            cmd += ["--assertion-rules", rules]
        rc, text = do(cmd, out=pre_md)
        if not a.dry_run:
            print("[%s] precheck：%s" % ("done" if rc == 0 else "FAIL", last_conclusion(text)))
        if rc != 0:
            failed = 1

    # 7 闭包复核（单代理，读两份硬性清单＋修复 diff）
    prompt = os.path.join(d, "_prompts", "closure_r%d.md" % n)
    clos = [os.path.join(d, "_%s_r%d_closure.exit" % (r, n)) for r in ("A", "B")]
    if not all(os.path.isfile(p) or a.dry_run for p in clos):
        print("[todo] 闭包复核未交：提示词 `%s`；交回后落 `_A_r%d_closure.exit`/`_B_r%d_closure.exit`"
              % (os.path.relpath(prompt, d), n, n))
        return 1 if failed else 0

    # 8 下一轮焦点清单
    snap = os.path.join(d, "_snap", "R%d" % n)
    focus = os.path.join(d, "_焦点清单_轮%d.md" % (n + 1))
    h = hard_count([ra, rb])
    cmd = [sys.executable, FOCUS, "--chapter-dir", d, "--out", focus,
           "--round", "轮%d" % (n + 1), "--report", ra, "--report", rb]
    if os.path.isdir(snap):
        cmd += ["--prev-snap", snap]
    if h == 0 and n % 3 != 0:
        cmd += ["--sample", str(a.sample), "--seed", str(a.seed)]
        how = "抽样 %g%%（seed=%d，每 3 轮强制全量）" % (a.sample * 100, a.seed)
    else:
        how = "全量" + ("（上轮硬性 %d）" % h if h else "（第 3 的倍数轮）")
    rc, text = do(cmd, out=None)
    print("%s[%s] 下一轮焦点清单（%s）：%s"
          % (tag, "done" if rc == 0 else "FAIL", how, os.path.basename(focus)))
    if rc != 0:
        failed = 1
    print("[todo] 下一轮 begin：`python -X utf8 %s --dir . --round %d --children-file \"%s\"`"
          "（先按提示词 `_prompts/A_r%d.md` 派 A/B；命令不带 ZCODE_SESSION_ID 前缀，子会话各用自己的 id）"
          % (os.path.basename(__file__), n + 1, ch, n + 1))
    print("[todo] 收段：`timeline_mark.py end --phase challenge --round %s质疑轮%d --children-file \"%s\" "
          "--artifact \"<已落盘产出>\" --evidence \"…\"`（--round-prefix 须与时间线轮次前缀一致，如 优化后·；"
          "产出先落盘再 end，不要手工提前 begin）"
          % (a.round_prefix, n, ch))
    return 1 if failed else 0


# ────────────────────────── selftest ──────────────────────────

CHAP = """## 一、示例章（1 条）

#### TC-X-01 示例（P1）

| 列 | 内容 |
| --- | --- |
| 前置条件 | 已登录系统 |
| 操作步骤 | 1. 执行动作 |
| 预期结果 | 页面返回结果 |
| 判断依据 | 需求要求返回结果（源：理解说明 §1.1） |
| 测试方法 | 场景法 |
"""


def selftest():
    tmp = tempfile.mkdtemp(prefix="rounddrive_")
    d = os.path.join(tmp, "line")
    os.makedirs(d)
    write(os.path.join(d, "01_X.md"), CHAP)
    write(os.path.join(d, "_A_r1_last.md"), "# 门禁A\n\n## 结论\n- 硬性 H=0 / 告警 W=1\n")
    write(os.path.join(d, "_B_r1_last.md"), "# 门禁B\n\n## 结论\n- 硬性 H 0 项 / 告警 W 2 项\n")
    items = [{"id": "F1", "severity": "建议", "file": "01_X.md", "tc": "TC-X-01",
              "snippet": "场景法", "fix": "补断言（需人工）"}]
    write(os.path.join(d, "_fix_round1.jsonl"),
          "\n".join(json.dumps(x, ensure_ascii=False) for x in items) + "\n")
    write(os.path.join(d, "_logs_A_r1.txt"),
          "OpenAI Codex v0.174.0\nsession id: 01a28698-90f1-7191-9080-aadcaf6f185d\n")
    write(os.path.join(d, "_logs_fix_r1_01.txt"),
          "OpenAI Codex v0.174.0\nsession id: 01a28698-90f2-7191-9080-aadcaf6f0001\n")

    buf = io.StringIO()
    old = sys.stdout
    sys.stdout = buf
    try:
        rc = main(["--dir", d, "--round", "1", "--dry-run"])
    finally:
        sys.stdout = old
    out = buf.getvalue()
    ok1 = (rc == 0 and "[dry-run] $" in out and "fix_pack.py" in out
           and "assertion_fix_apply.py" in out and "[todo]" in out)
    ok2 = not os.path.exists(os.path.join(d, "_fix_round1.md"))
    rows1 = append_subagents(d)
    rows2 = append_subagents(d)
    subs = read(os.path.join(d, "_subagents.jsonl")).splitlines()
    ok3 = (len(rows1) == 2 and not rows2 and len(subs) == 2
           and json.loads(subs[0])["role"] in ("A", "fix"))
    ok4 = all(k in json.loads(subs[0]) for k in ("sid", "title", "round", "role", "ts"))
    cases = [("dry-run 只打印不落盘", ok1 and ok2), ("子代理登记去重", ok3), ("jsonl 字段齐", ok4)]
    bad = 0
    for name, ok in cases:
        print(("PASS " if ok else "FAIL ") + name)
        bad += 0 if ok else 1
    print("---- %d/%d 通过 ----" % (len(cases) - bad, len(cases)))
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
