# -*- coding: utf-8 -*-
"""qa_writeback.py — 答疑拍板一键回写器（v1 2026-12-14）

解决"拍板后手写回写清单【拍板】行+汇总表+闭环状态+修改记录"的机械节点（实测手写约 2~3 分钟/批）。

用法：
  python qa_writeback.py --checklist <清单.md> --verdicts <verdicts.json> [--dry-run]
  python qa_writeback.py --checklist <清单.md> --verdicts <verdicts.json> --understanding <理解说明.md> \
        --und-anchor "见清单（Q24~Q28）" --und-line "<理解说明 §七 表中该行的新整行内容>" [--apply]

verdicts.json：
[
 {"q":"Q24","priority":"P0","verdict":"A：销方未维护主管税务机关→无法开票、开票阻断（走不到取码），不兜底",
  "status":"已拍板（A）","board":"**【拍板 · 2026-12-14（A）】** 销方公司未维护主管税务机关**无法开票、开票阻断**（走不到取机关代码那一步，不做兜底）。"}
]

动作（幂等，可重复跑）：
 ① §1.x 总览表 `| Qxx |` 行：已有"拍板"列→更新末列；无→行尾追加一列（表头缺"拍板"会提示先手工加）
 ② 逐条 `### Qxx` 段：在「对用例设计的影响」行后【拍板】行 插入/替换
 ③ §六 汇总表 `| Qxx |` 行状态列→status
 ④ §九 闭环状态：本轮待答复 / 本轮已答复 两行数字回填
 ⑤ 修改记录：追加一行（版本 v{max+1}）
 ⑥ 跑 confirmlist_check.py（如可定位），非 GREEN 提示人工确认
"""
import argparse, io, json, os, re, subprocess, sys
from datetime import date

TODAY = date.today().isoformat()

def load(p):
    return json.load(io.open(p, encoding="utf-8"))

def find_checker():
    """与脚本同目录的 confirmlist_check.py（Agent本体/tools），不写死机器绝对路径。"""
    here = os.path.dirname(os.path.abspath(__file__))
    for cand in [
        os.path.join(here, "confirmlist_check.py"),
        os.path.normpath(os.path.join(here, "..", "..", "tools", "confirmlist_check.py")),
    ]:
        if os.path.exists(cand):
            return cand
    return None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--checklist", required=True)
    ap.add_argument("--verdicts", required=True)
    ap.add_argument("--understanding")
    ap.add_argument("--und-anchor")
    ap.add_argument("--und-line")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--apply", action="store_true", help="确认写盘（缺省=只预演；先看 --dry-run 变更再 --apply）")
    ap.add_argument("--update-summary", action="store_true", help="同时回填 §九 闭环状态（需传入本轮全部 Q）")
    a = ap.parse_args()

    # 安全默认：未显式 --apply 一律按 dry-run 处理（幂等工具不默认写盘）
    if not a.apply:
        a.dry_run = True
        print("[SAFE] 未传 --apply，按 dry-run 处理（确认变更后再加 --apply 写盘）")

    vs = load(a.verdicts)
    t = io.open(a.checklist, encoding="utf-8").read()
    lines = t.split("\n")
    changes = []

    qset = {v["q"]: v for v in vs}

    # ① 总览表行：`| Qxx | ... |`（8 列以外的行）
    for i, ln in enumerate(lines):
        m = re.match(r"^\| (Q\d+) \|", ln)
        if not m or m.group(1) not in qset:
            continue
        q = m.group(1)
        cells = [c.strip() for c in ln.strip().strip("|").split("|")]
        # 判断是总览表（首列=Qxx 且列数>=5）还是汇总表（第3列=产品/用户口径）
        if len(cells) >= 6 and cells[2] not in ("产品", "用户口径＋代码库", "代码库/系统现状"):
            # 总览表：追加/更新最后一格为拍板摘要
            new = "| " + " | ".join(cells + [qset[q]["verdict"]]) + " |" if len(cells) == 5 else \
                  "| " + " | ".join(cells[:-1] + [qset[q]["verdict"]]) + " |"
            if new != ln:
                changes.append((i, "总览行", ln, new))
                lines[i] = new
        elif len(cells) >= 6:
            # 汇总表：更新状态列（末列）
            new = "| " + " | ".join(cells[:-1] + [qset[q]["status"]]) + " |"
            if new != ln:
                changes.append((i, "汇总行", ln, new))
                lines[i] = new

    # ② 逐条：### Qxx 段内【拍板】行 插入/替换
    i = 0
    while i < len(lines):
        m = re.match(r"^### (Q\d+)", lines[i])
        if m and m.group(1) in qset:
            q = m.group(1)
            j = i + 1
            end = len(lines)
            while j < len(lines) and not (lines[j].startswith("### ") or lines[j].startswith("## ")):
                j += 1
            seg_end = j
            has = None
            for k in range(i, seg_end):
                if "【拍板 ·" in lines[k]:
                    has = k
                    break
            if has is None:
                # 插在「对用例设计的影响」行之后；无该行则插在段末空行前
                insert_at = None
                for k in range(i, seg_end):
                    if lines[k].startswith("- **【对用例设计的影响】**"):
                        insert_at = k + 1
                        break
                if insert_at is None:
                    insert_at = seg_end
                lines.insert(insert_at, qset[q]["board"])
                changes.append((insert_at, "逐条插拍板", "", qset[q]["board"]))
                seg_end += 1
            else:
                if lines[has] != qset[q]["board"]:
                    changes.append((has, "逐条改拍板", lines[has], qset[q]["board"]))
                    lines[has] = qset[q]["board"]
        i += 1

    # ④ §九 闭环状态两行（仅 --update-summary 且覆盖全部本轮 Q 时）
    done = sum(1 for v in vs if v.get("status", "").startswith("已拍板"))
    total = len(vs)
    for i, ln in enumerate(lines if a.update_summary else []):
        if ln.startswith("| 本轮待答复 |"):
            new = "| 本轮待答复 | **%d**（已拍板 %d/%d） |" % (total - done, done, total)
            if new != ln:
                changes.append((i, "闭环待答复", ln, new))
                lines[i] = new
        elif ln.startswith("| 本轮已答复 |"):
            new = "| 本轮已答复 | **%d / %d**（已拍板） |" % (done, total)
            if new != ln:
                changes.append((i, "闭环已答复", ln, new))
                lines[i] = new

    # ⑤ 修改记录
    vers = [int(x) for x in re.findall(r"^\| v(\d+) \|", "\n".join(lines), re.M)]
    nv = (max(vers) + 1) if vers else 2
    qstr = "、".join(v["q"] for v in vs)
    if any(("**拍板回写（" in ln and TODAY in ln) for ln in lines):
        print("[SKIP] 修改记录已存在本次 Q 组合，跳过追加")
        qstr_skip = True
    else:
        qstr_skip = False
    row = "| v%d | %s | **拍板回写（%s）**：%s 结论写入总览/逐条/汇总/闭环；机检复跑 | 现行 |" % (
        nv, TODAY, qstr, "；".join("%s=%s" % (v["q"], v.get("verdict", "")[:40]) for v in vs))
    if not qstr_skip:
        for i, ln in enumerate(lines):
            if ln.startswith("| v%d |" % (nv - 1)):
                lines.insert(i + 1, row)
                changes.append((i + 1, "修改记录", "", row))
                break

    # 理解说明单行替换（可选）
    if a.understanding and a.und_anchor and a.und_line:
        ut = io.open(a.understanding, encoding="utf-8").read().split("\n")
        for i, ln in enumerate(ut):
            if a.und_anchor in ln:
                ut[i] = a.und_line
                if a.dry_run:
                    print("[DRY] 理解说明行替换 @%d: %s" % (i + 1, a.und_line[:80]))
                else:
                    io.open(a.understanding, "w", encoding="utf-8", newline="\n").write("\n".join(ut))
                    print("[OK] 理解说明更新 %s" % a.understanding)
                break

    print("=== 变更 %d 处 ===" % len(changes))
    for idx, kind, old, new in changes[:40]:
        print("  @%d [%s] %s" % (idx + 1, kind, new[:100]))

    if a.dry_run:
        print("[DRY-RUN] 未写盘")
        return
    io.open(a.checklist, "w", encoding="utf-8", newline="\n").write("\n".join(lines))
    print("[OK] 清单已写入 %s" % a.checklist)

    checker = find_checker()
    if checker:
        r = subprocess.run([sys.executable, checker, a.checklist], capture_output=True, text=True, encoding="utf-8", errors="replace")
        print(r.stdout.strip().splitlines()[-2] if r.stdout.strip() else "")
        print("机检退出码:", r.returncode)
        if r.returncode != 0:
            print("[FAIL] 清单机检未通过，回写后需人工复核（不静默放行）")
            sys.exit(1)

if __name__ == "__main__":
    main()
